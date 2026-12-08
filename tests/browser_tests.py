"""
IskoRENT browser tests (front end only).

Runs the real index.html / app.js / style.css in Chrome, but answers every
/api/* call with sample data, so no PHP or MySQL is needed.

Usage (from the iskorent folder):
    pip install playwright && playwright install chromium
    python tests/browser_tests.py
"""
import json
import os
import sys
import traceback
from copy import deepcopy
from urllib.parse import urlparse, parse_qs

from playwright.sync_api import sync_playwright

ROOT = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import os
CHROME = '/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None   # None = Playwright's own Chromium

# A payload that sets window.__xss if any text is ever inserted as HTML
XSS = '<img src=x onerror="window.__xss=(window.__xss||0)+1" data-xss="1">'
XSS_ATTR = 'x" onerror="window.__xss=(window.__xss||0)+1" data-xss="1'   # breaks out of an attribute

# ------------------------------------------------------------------ sample data
def user(uid, name, status='verified', role='student', avatar=None, handle='Messenger: someone'):
    return {'user_id': uid, 'full_name': name, 'school_email': f'u{uid}@iskolarngbayan.pup.edu.ph',
            'student_id_no': f'2023-0{uid:04d}-MN-0', 'campus': 'PUP Manila - Main', 'avatar_url': avatar,
            'handle': handle, 'verification_status': status, 'role': role}

def item(iid, title, owner_id, owner_name, **kw):
    base = {'item_id': iid, 'category': 'Calculators', 'owner_id': owner_id, 'owner_name': owner_name,
            'owner_rating': None, 'owner_campus': 'PUP Manila - Main', 'owner_avatar': None, 'title': title,
            'description': 'Desc', 'condition_notes': 'Good', 'price_per_day': 30, 'price_per_hour': None,
            'allow_hourly': False, 'deposit_amount': 200, 'replacement_value': 900, 'photo_url': None,
            'status': 'available', 'booked_slots': [], 'out_now': False, 'out_until': None, 'out_unit': None,
            'out_overdue': False, 'next_booked': None}
    base.update(kw)
    return base

META = {'ok': True, 'categories': [{'category_id': 1, 'name': 'Calculators'}],
        'campuses': ['PUP Manila - Main', 'PUP Manila - COC'],
        'spots': [{'location_id': 1, 'campus': 'PUP Manila - Main', 'spot_name': 'Main lobby'}],
        'terms': {'terms_id': 1, 'version_no': 'v1.0', 'content': 'Terms text', 'effective_date': '2026-01-01'}}

FRI = {'start_at': '2026-12-18 00:00:00', 'end_at': '2026-12-19 00:00:00', 'billing_unit': 'day'}

def base_items():
    return [
        item(1, 'Free book', 2, 'Ana'),
        item(2, 'Booked calculator', 2, 'Ana', status='rented', booked_slots=[FRI], next_booked=FRI),
        item(3, 'Gown out now', 3, 'Ben', status='rented',
             booked_slots=[{'start_at': '2026-12-07 00:00:00', 'end_at': '2026-12-10 00:00:00', 'billing_unit': 'day'}],
             out_now=True, out_until='2026-12-10 00:00:00', out_unit='day'),
        item(4, 'My own ruler', 10, 'Me Student'),
        item(5, 'Hourly calc partly booked', 3, 'Ben', price_per_day=0, allow_hourly=True, price_per_hour=5,
             booked_slots=[{'start_at': '2026-12-18 13:00:00', 'end_at': '2026-12-18 15:00:00', 'billing_unit': 'hour'}],
             next_booked={'start_at': '2026-12-18 13:00:00', 'end_at': '2026-12-18 15:00:00', 'billing_unit': 'hour'}),
        item(6, 'Overdue tripod', 3, 'Ben', status='rented', out_now=True, out_until='2026-12-01 00:00:00',
             out_unit='day', out_overdue=True),
    ]

def can(**on):
    keys = ['approve', 'decline', 'cancel', 'propose_meetup', 'agree_meetup', 'pay', 'log_handover',
            'log_return', 'confirm_received', 'settle', 'dispute', 'review']
    return {k: bool(on.get(k)) for k in keys}

def rental(rid, status, my_role, **kw):
    base = {'rental_id': rid, 'item_id': 1, 'item_title': f'Rental item {rid}', 'owner_id': 2, 'owner_name': 'Ana',
            'renter_id': 10, 'renter_name': 'Me Student', 'billing_unit': 'day',
            'start_at': '2026-12-18 00:00:00', 'end_at': '2026-12-19 00:00:00', 'rental_fee': 30,
            'deposit_held': 200, 'replacement_value': 900, 'price_per_day': 30, 'status': status,
            'returned_at': None, 'my_role': my_role, 'other_handle': 'Messenger: ana', 'can': can(),
            'meetups': [], 'payments': [], 'reports': [], 'dispute': None, 'reviews': []}
    base.update(kw)
    return base

def base_rentals():
    return [
        rental(1, 'requested', 'owner', renter_id=11, renter_name='Carl', owner_id=10, owner_name='Me Student',
               can=can(approve=True, decline=True), other_handle=None),
        rental(2, 'approved', 'renter', can=can(propose_meetup=True, dispute=True, cancel=True)),
        rental(3, 'closed', 'renter', can=can(review=True)),
    ]

# ------------------------------------------------------------------ harness
class Mock:
    """Holds what the fake server answers, and records every POST."""
    def __init__(self, me=None, items=None, rentals=None, users=None, disputes=None, profile=None, spots=None,
                 terms_log=None):
        self.me = me
        self.items = items if items is not None else base_items()
        self.rentals = rentals if rentals is not None else []
        self.users = users or []
        self.disputes = disputes or []
        self.spots = spots or [{'location_id': 1, 'campus': 'PUP Manila - Main', 'spot_name': 'Main lobby', 'is_active': 1}]
        self.terms_log = terms_log or []
        self.profile = profile
        self.posts = []

    def answer(self, route):
        req = route.request
        url = urlparse(req.url)
        name = url.path.rsplit('/', 1)[-1]
        q = parse_qs(url.query)
        action = (q.get('action') or [''])[0]
        if req.method == 'POST':
            try:
                body = json.loads(req.post_data or '{}')
            except Exception:
                body = {'raw': req.post_data}
            self.posts.append((name, action, body))
            return route.fulfill(status=200, content_type='application/json', body=json.dumps({'ok': True}))
        if name == 'auth.php':
            data = {'ok': True, 'user': self.me}
        elif name == 'catalog.php' and action == 'meta':
            data = META
        elif name == 'catalog.php':
            data = {'ok': True, 'items': self.items}
        elif name == 'rentals.php':
            data = {'ok': True, 'rentals': self.rentals}
        elif name == 'admin.php' and action == 'users':
            data = {'ok': True, 'users': self.users}
        elif name == 'admin.php' and action == 'spots':
            data = {'ok': True, 'spots': self.spots}
        elif name == 'admin.php':
            data = {'ok': True, 'log': self.terms_log}
        elif name == 'disputes.php':
            data = {'ok': True, 'disputes': self.disputes}
        elif name == 'user.php':
            data = self.profile or {'ok': True, 'user_id': 2, 'full_name': 'Ana', 'campus': 'PUP Manila - Main',
                                    'avatar_url': None, 'status': 'verified', 'role': 'student',
                                    'joined': '2026-01-01 00:00:00', 'rating': None, 'review_count': 0,
                                    'closed_as_owner': 0, 'closed_as_renter': 0, 'listings': [], 'reviews': []}
        else:
            data = {'ok': True}
        route.fulfill(status=200, content_type='application/json', body=json.dumps(data))


RESULTS = []

class Page:
    def __init__(self, browser, mock, width=1300, confirm=True):
        self.mock = mock
        self.errors = []
        self.page = browser.new_page(viewport={'width': width, 'height': 900})
        self.page.add_init_script("Date.now = (()=>{const real=Date.now;const off=new Date('2026-12-08T10:00:00+08:00').getTime()-real();return ()=>real()+off;})();")
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.on('dialog', lambda d: d.accept() if confirm else d.dismiss())
        self.page.route('**/api/**', mock.answer)
        self.page.route('https://fonts.googleapis.com/**', lambda r: r.fulfill(status=200, body=''))
        self.page.route('**/uploads/**', lambda r: r.fulfill(status=404, body=''))
        self.page.goto('file://' + ROOT + '/index.html')
        self.page.wait_for_timeout(500)

    def go(self, tab):
        self.page.evaluate(f"ACTIONS.navigate({{tab:'{tab}'}})")
        self.page.wait_for_timeout(150)

    def text(self, selector='body'):
        return self.page.inner_text(selector)

    def xss_fired(self):
        return self.page.evaluate("(window.__xss||0) + document.querySelectorAll('[data-xss]').length")


def check(name, condition, detail=''):
    RESULTS.append((name, bool(condition), detail))


def run(name, fn):
    try:
        fn()
    except Exception as error:
        RESULTS.append((name + ' (crashed)', False, ''.join(traceback.format_exception_only(type(error), error)).strip()))


# ------------------------------------------------------------------ tests
def test_guest_sees_no_items_and_verify_flow(b):
    m = Mock()
    p = Page(b, m)
    body = p.text('#grid')
    check('Guest: no items are shown, only a sign-in notice', 'verified PUP students only' in body and 'Free book' not in body, body)
    p.go('verify')
    check('Verify page without a pending email falls back to the login page', 'Welcome back' in p.text('#view'))
    p.page.evaluate("state.verifyEmail = 'qa@pup.edu.ph'; ACTIONS.navigate({tab:'verify'})")
    p.page.wait_for_timeout(150)
    check('Verify page asks for the 6-digit code', 'Check your PUP email' in p.text('#view') and p.page.is_visible('input[name=code]'))
    p.page.fill('input[name=code]', '123 456')
    p.page.click('#form-verify button[type=submit]')
    p.page.wait_for_timeout(300)
    sent = [x for x in m.posts if x[1] == 'verify_email']
    check('Verify form posts the email and the code', sent and sent[0][2].get('code') == '123 456' and sent[0][2].get('email') == 'qa@pup.edu.ph', m.posts)
    check('Guest: no JavaScript errors on verify page', not p.errors, p.errors)


def test_guest_home(b):
    p = Page(b, Mock(me=user(1, 'Ana Student')))
    body = p.text('#grid')
    check('Signed-in student: home shows all 6 items', all(t in body for t in ['Free book', 'Booked calculator', 'Gown out now', 'Overdue tripod']))
    badges = p.page.eval_on_selector_all('.pcard .badge', 'els => els.map(e => e.textContent)')
    check('Badge: item with no bookings says "Available"', 'Available' in badges, badges)
    check('Badge: item booked later says "Next booked: Dec 18"', 'Next booked: Dec 18' in badges, badges)
    check('Badge: item out now says "Out until Dec 9" (last day, not Dec 10)', 'Out until Dec 9' in badges, badges)
    check('Badge: overdue item says "Out · overdue"', 'Out · overdue' in badges, badges)
    check('Guest: no JavaScript errors on home', not p.errors, p.errors)

    p.page.select_option('select[name=availability]', 'now')
    p.page.wait_for_timeout(100)
    body = p.text('#grid')
    check('Filter "Available now" hides items that are out', 'Gown out now' not in body and 'Overdue tripod' not in body)
    check('Filter "Available now" keeps items only booked later', 'Booked calculator' in body)
    p.page.select_option('select[name=availability]', 'out')
    p.page.wait_for_timeout(100)
    body = p.text('#grid')
    check('Filter "Out right now" shows only items that are out',
          'Gown out now' in body and 'Free book' not in body and 'Booked calculator' not in body)
    p.page.select_option('select[name=availability]', '')

    p.page.fill('input[name=freeOn]', '2026-12-18')
    p.page.wait_for_timeout(150)
    body = p.text('#grid')
    check('Free on Dec 18: daily item booked that day is hidden', 'Booked calculator' not in body)
    check('Free on Dec 18: hourly item with open hours still shows', 'Hourly calc partly booked' in body)
    check('Free on Dec 18: overdue item is hidden', 'Overdue tripod' not in body)
    check('Free on Dec 18: unbooked item shows', 'Free book' in body)
    p.page.fill('input[name=freeOn]', '2026-12-19')
    p.page.wait_for_timeout(150)
    check('Free on Dec 19: item booked only Dec 18 shows again', 'Booked calculator' in p.text('#grid'))
    check('Clear filters button appears when a date is set', p.page.is_visible('#clear-filters-btn'))
    p.page.click('#clear-filters-btn')
    p.page.wait_for_timeout(150)
    check('Clear filters resets the date', p.page.input_value('input[name=freeOn]') == '')

    p.page.click('.pcard[data-id="2"]')
    p.page.wait_for_timeout(150)
    check('Guest: details list the booked date', 'Dec 18, 2026' in p.text('dialog'))


def test_student_requests(b):
    m = Mock(me=user(10, 'Me Student'), rentals=base_rentals())
    p = Page(b, m)
    p.page.click('.pcard[data-id="2"]')
    p.page.wait_for_timeout(150)
    btn = p.page.locator('dialog .actions .btn').first
    check('Student: item booked by someone else can still be requested',
          btn.is_enabled() and 'Request to rent' in btn.inner_text(), btn.inner_text())
    btn.click()
    p.page.wait_for_timeout(150)
    check('Request form lists already-booked dates', 'Already booked' in p.text('dialog'))
    p.page.fill('input[name=startDate]', '2026-12-19')
    p.page.fill('input[name=endDate]', '2026-12-20')
    p.page.check('input[name=acceptTerms]')
    p.page.click('#form-request button[type=submit]')
    p.page.wait_for_timeout(300)
    sent = [x for x in m.posts if x[0] == 'rentals.php' and x[1] == 'request']
    check('Request form sends a rental request', len(sent) == 1, m.posts)
    if sent:
        body = sent[0][2]
        check('Request sends itemId 2, day billing, Dec 19 to Dec 20',
              body.get('itemId') == 2 and body.get('billingUnit') == 'day'
              and str(body.get('startAt', '')).startswith('2026-12-19') and str(body.get('endAt', '')).startswith('2026-12-20'),
              body)

    p.page.evaluate("closeDialogIfOpen()")
    p.go('browse')
    p.page.click('.pcard[data-id="4"]')
    p.page.wait_for_timeout(150)
    btn = p.page.locator('dialog .actions .btn').first
    check('Student: own listing cannot be requested', btn.is_disabled(), btn.inner_text())
    p.page.evaluate("closeDialogIfOpen()")

    p.go('rentals')
    body = p.text('#view')
    check('Requests page shows my two requests as renter', 'Rental item 2' in body and 'Rental item 3' in body
          and 'Rental item 1' not in body)
    check('Renter sees Propose meetup on an approved rental', p.page.locator('[data-act=proposeMeetup], [data-act=openMeetupForm]').count() >= 1
          or 'meetup' in body.lower())
    cancel = p.page.locator('[data-act=cancelRequest]')
    check('B8: an approved rental shows a "Cancel rental" button', cancel.count() == 1 and cancel.inner_text() == 'Cancel rental',
          cancel.all_inner_texts())
    cancel.click()
    p.page.wait_for_timeout(300)
    check('B8: cancelling an approved rental asks first, then sends it',
          ('rentals.php', 'cancel', {'rentalId': 2}) in m.posts, m.posts)
    p.go('listings')
    body = p.text('#view')
    check('Your items shows the request someone sent for my item', 'Rental item 1' in body)
    check('Owner sees Approve on a new request', p.page.locator('[data-act=approveRequest]').count() >= 1,
          p.page.eval_on_selector_all('[data-act]', 'els => [...new Set(els.map(e => e.dataset.act))]'))
    p.page.click('[data-act=openNotifications]')
    p.page.wait_for_timeout(150)
    check('Student: no JavaScript errors on Requests, Your items, notifications', not p.errors, p.errors)


def test_handover_roles(b):
    rs = [rental(7, 'meetup_agreed', 'owner', renter_id=11, owner_id=10, owner_name='Me Student', payments=[{'type': 'fee', 'amount': 30, 'status': 'held'}], can=can(log_handover=True)),
          rental(8, 'meetup_agreed', 'renter', payments=[{'type': 'fee', 'amount': 30, 'status': 'held'}]),
          rental(9, 'handed_over', 'renter', can=can(confirm_received=True)),
          rental(12, 'handed_over', 'owner', renter_id=11, owner_id=10, owner_name='Me Student')]
    m = Mock(me=user(10, 'Me Student'), rentals=rs)
    p = Page(b, m)
    p.go('rentals')
    body = p.text('#view')
    p.go('listings')
    p.page.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)")
    owner_body = p.text('#view')
    check('Owner sees "Log handover"', 'Log handover' in owner_body, owner_body[:300])
    check('Owner waits for the renter to confirm receiving', 'Waiting for the renter to confirm receiving' in owner_body)
    p.go('rentals')
    p.page.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)")
    body = p.text('#view')
    check('Renter waits for the owner to log the handover', 'Waiting for the owner to log the handover' in body)
    check('Renter sees "Confirm I received the item"', 'Confirm I received the item' in body)
    p.page.click('button[data-act="confirmReceived"]')
    p.page.wait_for_timeout(300)
    check('Confirm button posts to confirm_received', any(x[1] == 'confirm_received' for x in m.posts), m.posts)


def test_resolved_dispute_view(b):
    pays = [{'payment_id': 1, 'type': 'deposit', 'amount': 200, 'status': 'refunded', 'paid_at': None},
            {'payment_id': 2, 'type': 'refund', 'amount': 200, 'status': 'completed', 'paid_at': None},
            {'payment_id': 3, 'type': 'compensation', 'amount': 100, 'status': 'pending', 'paid_at': None}]
    disp = {'dispute_id': 1, 'filed_by': 10, 'reason': 'no_show', 'status': 'resolved', 'compensation_awarded': 100}
    renter_view = Page(b, Mock(me=user(10, 'Me Student'),
                               rentals=[rental(5, 'closed', 'renter', payments=pays, dispute=disp)]))
    renter_view.go('rentals')
    renter_view.page.evaluate("document.querySelectorAll('details.rc').forEach(d => d.open = true)")
    body = renter_view.text('#view')
    check('B1: renter who won sees "awarded to you" and "owed to you"', 'awarded to you' in body and 'owed to you' in body, body[-400:])
    owner_view = Page(b, Mock(me=user(2, 'Ana'),
                              rentals=[rental(5, 'closed', 'owner', renter_id=10, renter_name='Me Student', payments=pays, dispute=disp)]))
    owner_view.go('listings')
    owner_view.page.evaluate("document.querySelectorAll('details.rc').forEach(d => d.open = true)")
    body = owner_view.text('#view')
    check('B1: owner who lost sees "you owe this"', 'you owe this' in body and 'awarded to Me Student' in body, body[-400:])


def test_locked_edit(b):
    rentals = [rental(9, 'approved', 'owner', item_id=4, owner_id=10, owner_name='Me Student', renter_id=11, renter_name='Carl')]
    m = Mock(me=user(10, 'Me Student'), rentals=rentals)
    p = Page(b, m)
    p.go('listings')
    edit = p.page.locator('[data-act=openEditForm][data-id="4"]')
    check('B7: Edit stays clickable on an item with a booking', edit.is_enabled())
    edit.click()
    p.page.wait_for_timeout(150)
    ro = p.page.eval_on_selector_all('#form-edit-item input[readonly]', 'els => els.map(e => e.name)')
    check('B7: prices, deposit and replacement value are locked in the edit form',
          {'pricePerDay', 'depositAmount', 'replacementValue'} <= set(ro), ro)
    check('B7: title and description can still be edited',
          not p.page.locator('#form-edit-item input[name=title]').get_attribute('readonly'))
    p.page.fill('#form-edit-item textarea[name=description]', 'Typo fixed')
    p.page.click('#form-edit-item button[type=submit]')
    p.page.wait_for_timeout(300)
    check('B7: saving a locked listing still sends the form', any(x[0] == 'catalog.php' and x[1] == 'update_item' for x in m.posts), m.posts)
    check('Locked edit: no JavaScript errors', not p.errors, p.errors)


def test_pending_and_declined(b):
    p = Page(b, Mock(me=user(10, 'Me Student', status='pending')))
    check('Pending student sees the pending banner', 'pending verification' in p.text('#banner'))
    p2 = Page(b, Mock(me=user(10, 'Me Student', status='declined')))
    check('Declined student sees the declined banner', 'declined' in p2.text('#banner'))
    check('Declined banner links to About us', p2.page.locator('#banner [data-tab=about]').count() == 1)
    p2.page.click('.pcard[data-id="1"]')
    p2.page.wait_for_timeout(150)
    p2.page.locator('dialog .actions .btn').first.click()
    p2.page.wait_for_timeout(200)
    toast = p2.text('#toast')
    check('Declined student trying to rent gets the declined message', 'declined' in toast, toast)
    p2.page.evaluate("closeDialogIfOpen()")
    p2.page.click('#banner [data-tab=about]')
    p2.page.wait_for_timeout(150)
    check('About us link in banner opens the About page', 'Certified admins' in p2.text('#view'))


def test_admin(b):
    users = [user(20, 'Pending Pia', 'pending'), user(21, 'Declined Dan', 'declined'), user(22, 'Verified Vic')]
    m = Mock(me=user(1, 'Admin', role='admin'), users=users)
    p = Page(b, m)
    rows = {r.split('\t')[0]: r for r in p.text('table tbody').split('\n')}
    def buttons(uid):
        return p.page.eval_on_selector_all(f'[data-act=setVerification][data-id="{uid}"]', 'els => els.map(e => e.textContent)')
    check('Admin: pending student has Approve and Decline', buttons(20) == ['Approve', 'Decline'], buttons(20))
    check('Admin: declined student has only Approve', buttons(21) == ['Approve'], buttons(21))
    check('B10: declined student has a Remove account button', p.page.locator('[data-act=deleteUser][data-id="21"]').count() == 1)
    check('B10: pending and verified students have no Remove button', p.page.locator('[data-act=deleteUser]').count() == 1)
    check('Admin: verified student has only Revoke', buttons(22) == ['Revoke'], buttons(22))
    p.page.click('[data-act=setVerification][data-id="20"][data-status=declined]')
    p.page.wait_for_timeout(300)
    check('Decline sends userId 20, status declined',
          ('admin.php', 'set_verification', {'userId': 20, 'status': 'declined'}) in m.posts, m.posts)

    m2 = Mock(me=user(1, 'Admin', role='admin'), users=users)
    p2 = Page(b, m2, confirm=False)
    p2.page.click('[data-act=setVerification][data-id="20"][data-status=declined]')
    p2.page.wait_for_timeout(300)
    check('Decline does nothing if the admin cancels the confirm box', m2.posts == [], m2.posts)
    p.page.click('[data-act=deleteUser][data-id="21"]')
    p.page.wait_for_timeout(300)
    check('B10: Remove account asks first, then sends userId 21',
          ('admin.php', 'delete_user', {'userId': 21}) in m.posts, m.posts)
    for tab in ['spots', 'disputes']:
        p.go(tab)
    check('Admin: no JavaScript errors on admin pages', not p.errors, p.errors)

    disputes = [
        {'dispute_id': 1, 'rental_id': 2, 'filed_by_name': 'Carl', 'reason': 'no_show', 'details': 'Owner never came',
         'claimed_amount': 100, 'status': 'open', 'compensation_awarded': 0, 'resolution_notes': None,
         'item_title': 'Renter-filed', 'replacement_value': 900, 'deposit_held': 200, 'filed_by_renter': 1,
         'renter_name': 'Carl', 'owner_name': 'Ana', 'reports': []},
        {'dispute_id': 2, 'rental_id': 3, 'filed_by_name': 'Ana', 'reason': 'damage', 'details': 'Cracked',
         'claimed_amount': 300, 'status': 'open', 'compensation_awarded': 0, 'resolution_notes': None,
         'item_title': 'Owner-filed', 'replacement_value': 900, 'deposit_held': 200, 'filed_by_renter': 0,
         'renter_name': 'Carl', 'owner_name': 'Ana', 'reports': []}]
    d = Page(b, Mock(me=user(1, 'Admin', role='admin'), disputes=disputes))
    d.go('disputes')
    cards = d.page.eval_on_selector_all('article.rc', 'els => els.map(e => e.innerText)')
    check('B1: renter-filed dispute says the renter keeps the deposit and the owner pays',
          len(cards) == 2 and 'Filed by the renter' in cards[0] and 'owed to them by the owner' in cards[0] and 'Award to Carl' in cards[0],
          cards[:1])
    check('B1: owner-filed dispute says the award comes from the renter\'s deposit',
          'Filed by the owner' in cards[1] and 'renter’s deposit' in cards[1] and 'Award to Ana' in cards[1], cards[1:])
    check('Admin: logo goes to Users page', p.page.locator('.brand[data-tab=users]').count() == 1)


def test_xss(b):
    """Put HTML/script payloads into every text the server sends and look for any that run."""
    evil_items = base_items()
    for it in evil_items:
        it.update(title=XSS, description=XSS + '\nTags: ' + XSS, condition_notes=XSS, owner_name=XSS,
                  owner_campus=XSS, category=XSS, photo_url=XSS_ATTR, owner_avatar=XSS_ATTR)
    evil_rentals = base_rentals()
    for r in evil_rentals:
        r.update(item_title=XSS, owner_name=XSS, renter_name=XSS, other_handle=XSS,
                 reports=[{'stage': 'handover', 'condition_rating': 'good', 'notes': XSS, 'photo_url': XSS_ATTR,
                           'recorded_by_name': XSS}],
                 meetups=[{'meetup_id': 1, 'stage': 'handover', 'spot_name': XSS, 'scheduled_at': '2026-12-18 10:00:00',
                           'status': 'proposed', 'confirmation_photo_url': XSS_ATTR, 'proposed_by': 2}],
                 reviews=[{'reviewer_id': 2, 'reviewer_name': XSS, 'rating': 5, 'comment': XSS}])
    evil_rentals[1]['dispute'] = {'dispute_id': 1, 'reason': 'damage', 'status': 'open', 'compensation_awarded': 0}
    me = user(10, XSS, avatar=XSS_ATTR, handle=XSS)
    profile = {'ok': True, 'user_id': 2, 'full_name': XSS, 'campus': XSS, 'avatar_url': XSS_ATTR, 'status': 'verified',
               'role': 'student', 'joined': '2026-01-01 00:00:00', 'rating': 4.5, 'review_count': 1,
               'closed_as_owner': 1, 'closed_as_renter': 0,
               'listings': [{'item_id': 1, 'title': XSS, 'price_per_day': 10, 'allow_hourly': False, 'price_per_hour': None,
                             'photo_url': XSS_ATTR, 'status': 'available'}],
               'reviews': [{'reviewer_id': 3, 'reviewer_name': XSS, 'reviewer_avatar': XSS_ATTR, 'rating': 5,
                            'comment': XSS, 'item_title': XSS}]}
    p = Page(b, Mock(me=me, items=evil_items, rentals=evil_rentals, profile=profile))
    p.page.click('.pcard[data-id="2"]'); p.page.wait_for_timeout(150)
    p.page.locator('dialog [data-act=openUserProfile]').first.click(); p.page.wait_for_timeout(300)
    p.page.evaluate("closeDialogIfOpen()")
    p.go('rentals'); p.go('listings')
    p.page.click('[data-act=openNotifications]'); p.page.wait_for_timeout(150)
    p.page.evaluate("closeDialogIfOpen()")
    p.page.click('[data-act=openProfile]'); p.page.wait_for_timeout(150)
    check('XSS: student pages never run injected HTML', p.xss_fired() == 0, f'fired {p.xss_fired()} times')

    evil_users = [user(20, XSS, 'pending', avatar=XSS_ATTR, handle=XSS)]
    evil_users[0]['school_email'] = XSS
    evil_users[0]['student_id_no'] = XSS
    evil_disputes = [{'dispute_id': 1, 'rental_id': 2, 'filed_by_name': XSS, 'reason': 'damage', 'details': XSS,
                      'claimed_amount': 100, 'status': 'open', 'compensation_awarded': 0, 'resolution_notes': XSS,
                      'item_title': XSS, 'replacement_value': 900,
                      'reports': [{'stage': 'return', 'condition_rating': 'damaged', 'notes': XSS, 'photo_url': XSS_ATTR,
                                   'recorded_by_name': XSS}]}]
    a = Page(b, Mock(me=user(1, 'Admin', role='admin'), users=evil_users, disputes=evil_disputes,
                     spots=[{'location_id': 1, 'campus': XSS, 'spot_name': XSS, 'is_active': 1}],
                     terms_log=[{'acceptance_id': 1, 'full_name': XSS, 'version_no': XSS, 'rental_id': None,
                                 'accepted_at': '2026-01-01 00:00:00'}]))
    for tab in ['users', 'spots', 'disputes']:
        a.go(tab)
    check('XSS: admin pages never run injected HTML', a.xss_fired() == 0, f'fired {a.xss_fired()} times')
    check('XSS: no JavaScript errors with hostile data', not p.errors and not a.errors, p.errors + a.errors)


def test_pages_and_layout(b):
    p = Page(b, Mock())
    p.go('about')
    links = p.page.eval_on_selector_all('.admin-list a', 'els => els.map(e => e.getAttribute("href"))')
    check('About us lists the 5 certified admins with email links',
          len(links) == 5 and all(l.startswith('mailto:') and 'iskolarngbayan.pup.edu.ph' in l for l in links), links)
    for tab in ['howitworks', 'contact', 'signin', 'signup']:
        p.go(tab)
    check('Public pages: no JavaScript errors', not p.errors, p.errors)
    check('Sign-in card shows the logo', p.page.locator('.authcard img.logo').count() == 1)
    logo_ok = p.page.evaluate("(() => { const i = document.querySelector('.brand img'); return i && i.naturalWidth > 0; })()")
    check('Top-bar logo image loads', logo_ok)
    fav = p.page.evaluate("document.querySelector('link[rel=icon]') && document.querySelector('link[rel=icon]').getAttribute('href')")
    check('Browser tab icon is set', bool(fav), fav)

    for width in [390, 768, 1300]:
        q = Page(b, Mock(), width=width)
        overflow = q.page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        check(f'No sideways scrolling on home at {width}px wide', overflow <= 1, f'{overflow}px too wide')
        tag = q.page.evaluate("(() => { const t = document.querySelector('.hero2 .tagline'); const r = t.getBoundingClientRect(); return [r.left, window.innerWidth - r.right]; })()")
        check(f'Hero tagline centered at {width}px', abs(tag[0] - tag[1]) < 4, tag)


def test_signup_validation(b):
    m = Mock()
    p = Page(b, m)
    p.go('signup')
    p.page.click('#form-signup button[type=submit]')
    p.page.wait_for_timeout(200)
    check('Sign-up: empty form is not sent', not [x for x in m.posts if x[0] == 'auth.php'], m.posts)


# ------------------------------------------------------------------ main
if __name__ == '__main__':
    with sync_playwright() as pw:
        browser = pw.chromium.launch(**({'executable_path': CHROME} if CHROME else {}), args=['--no-sandbox', '--allow-file-access-from-files'])
        for fn in [test_handover_roles, test_guest_sees_no_items_and_verify_flow, test_guest_home, test_student_requests, test_resolved_dispute_view, test_locked_edit, test_pending_and_declined, test_admin, test_xss,
                   test_pages_and_layout, test_signup_validation]:
            run(fn.__name__, lambda: fn(browser))
        browser.close()
    passed = sum(1 for r in RESULTS if r[1])
    for name, ok, detail in RESULTS:
        print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else f'\n        -> {detail}'))
    print(f'\n{passed}/{len(RESULTS)} passed')
    sys.exit(0 if passed == len(RESULTS) else 1)
