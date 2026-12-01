'use strict';
/* =====================================================================
   IskoRENT – application logic (vanilla JavaScript)

   How the app works, in five steps:
   1. `state` is ONE object that holds what the page needs right now
      (the signed-in user, items, rentals...). It is a COPY of what the
      server sent. The real data lives in the MySQL database.
   2. render() redraws the page from `state` for the current role and tab.
   3. Every button has a data-act="name". ACTIONS[name] says what it does.
   4. Every form has an id. FORM_HANDLERS[id] says what happens on submit.
   5. Each action calls the PHP API (api/*.php). When the server answers,
      refreshAndRender() downloads the fresh data and redraws the page.
   ===================================================================== */


/* =====================================================================
   1. CONSTANTS
   ===================================================================== */
const API_BASE = 'api/';

// Filled in from the server (catalog.php?action=meta) as soon as the page loads.
const TERMS = { version: '', effectiveDate: '', text: '' };

let CATEGORIES = ['Calculators', 'Lab Gowns', 'Books', 'Drafting/Engineering Tools'];
const CATEGORY_ICONS = {
  'Calculators': '🧮',
  'Lab Gowns': '🥼',
  'Books': '📚',
  'Drafting/Engineering Tools': '📐'
};
let CAMPUSES = ['PUP Manila - CEA', 'PUP Manila - COC', 'PUP Manila - ITECH'];
const CONDITIONS = ['Excellent', 'Good', 'Fair', 'Damaged'];   // best to worst
const DISPUTE_REASONS = ['Damage', 'Loss', 'Late Return', 'No-Show'];

// The database stores short codes; these are the words people read
const REASON_LABELS = { damage: 'Damage', loss: 'Loss', late: 'Late Return', no_show: 'No-Show' };

// The rental workflow, in order (matches the progress bar on each rental card)
const RENTAL_STEPS = ['requested', 'approved', 'meetup_agreed', 'handed_over', 'returned', 'closed'];

// Which tabs each kind of visitor sees. Guests can browse freely, but must
// sign in to act. A student is BOTH a renter and an owner with one account.
const TABS_FOR_GUEST = ['browse', 'signin', 'signup'];
const TABS_FOR_STUDENT = ['browse', 'rentals', 'listings'];
const TABS_FOR_ADMIN = ['users', 'spots', 'disputes'];

const TAB_LABELS = {
  browse: 'Browse items',
  rentals: 'My rentals',
  listings: 'My listings',
  signin: 'Sign in',
  signup: 'Sign up',
  users: 'Users & verification',
  spots: 'Meetup spots',
  disputes: 'Disputes & terms log'
};

// Which badge color each status text gets
const GOOD_STATUSES = ['verified', 'completed', 'refunded', 'resolved', 'closed', 'Available',
                       'Active', 'agreed', 'meetup_agreed', 'done'];
const WARNING_STATUSES = ['pending', 'open', 'held', 'requested', 'proposed', 'under_review'];
const BAD_STATUSES = ['Rented', 'Inactive', 'disputed', 'rejected', 'cancelled', 'no_show'];


/* =====================================================================
   2. STATE AND TALKING TO THE SERVER
   ===================================================================== */
let state = {
  sessionUser: null,     // null = guest (not signed in)
  tab: 'browse',
  filters: { search: '', category: '', availability: '' },
  items: [],
  spots: [],
  rentals: [],           // the signed-in student's rentals AND requests on their items
  users: [],             // admin only
  disputes: [],          // admin only
  termsLog: []           // admin only
};

// True while a request is running, so a double click cannot send it twice
let requestInProgress = false;

// Send one request to the PHP API and return its JSON answer.
// Throws an Error with a readable message when the server says no.
async function api(path, options) {
  options = options || {};
  const settings = { method: options.method || 'GET', credentials: 'same-origin', headers: {} };
  if (settings.method === 'POST') {
    settings.headers['X-Requested-With'] = 'renthub';      // the server requires this on every POST
    if (options.formData) {
      settings.body = options.formData;                      // photo uploads
    } else {
      settings.headers['Content-Type'] = 'application/json';
      settings.body = JSON.stringify(options.body || {});
    }
  }

  let response;
  try {
    response = await fetch(API_BASE + path, settings);
  } catch (error) {
    throw new Error('Cannot reach the server. Is Apache running, and are you using http://localhost/ ?');
  }
  let data;
  try {
    data = await response.json();
  } catch (error) {
    throw new Error('The server sent an unexpected answer.');
  }
  if (!response.ok || !data.ok) {
    if (response.status === 401 && state.sessionUser) {
      state.sessionUser = null;                              // the session ended: show the sign-in page
      state.tab = 'signin';
    }
    throw new Error(data.error || 'Something went wrong.');
  }
  return data;
}

// ----- Converting the server's field names into the names this file uses -----
function toLocalDateTime(value) {
  return value ? String(value).replace(' ', 'T') : null;
}

function capitalize(word) {
  return word ? word.charAt(0).toUpperCase() + word.slice(1) : '';
}

// Add or remove whole days from a "YYYY-MM-DD" text without time-zone surprises
function shiftDate(dateText, days) {
  const date = new Date(dateText + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function adaptUser(row) {
  return { id: row.user_id, fullName: row.full_name, email: row.school_email, studentId: row.student_id_no,
           campus: row.campus, handle: row.handle || '—', status: row.verification_status, role: row.role };
}

function adaptItem(row) {
  return { id: row.item_id, category: row.category, ownerId: row.owner_id, ownerName: row.owner_name,
           ownerRating: row.owner_rating, title: row.title, description: row.description,
           conditionNotes: row.condition_notes, pricePerDay: row.price_per_day, depositAmount: row.deposit_amount,
           replacementValue: row.replacement_value, status: capitalize(row.status) };   // 'available' -> 'Available'
}

function adaptRental(row) {
  const isDaily = row.billing_unit === 'day';
  return {
    id: row.rental_id, itemId: row.item_id, itemTitle: row.item_title,
    ownerId: row.owner_id, ownerName: row.owner_name, renterId: row.renter_id, renterName: row.renter_name,
    startDate: row.start_at.slice(0, 10),
    // A daily rental ends at midnight AFTER its last day, so show the last day itself
    endDate: isDaily ? shiftDate(row.end_at.slice(0, 10), -1) : row.end_at.slice(0, 10),
    rentalFee: row.rental_fee, depositHeld: row.deposit_held, replacementValue: row.replacement_value,
    status: row.status, returnedAt: toLocalDateTime(row.returned_at),
    myRole: row.my_role, otherHandle: row.other_handle, can: row.can,
    meetups: row.meetups.map(function (meetup) {
      return { id: meetup.meetup_id, stage: meetup.stage, spotName: meetup.spot_name,
               scheduledAt: toLocalDateTime(meetup.scheduled_at), status: meetup.status,
               photoUrl: meetup.confirmation_photo_url, proposedBy: meetup.proposed_by };
    }),
    payments: row.payments,
    reports: row.reports.map(adaptReport),
    dispute: row.dispute ? {
      id: row.dispute.dispute_id, reason: REASON_LABELS[row.dispute.reason], status: row.dispute.status,
      compensationAwarded: row.dispute.compensation_awarded } : null,
    reviews: row.reviews.map(function (review) {
      return { reviewerId: review.reviewer_id, reviewerName: review.reviewer_name,
               rating: review.rating, comment: review.comment };
    })
  };
}

function adaptReport(row) {
  return { stage: row.stage, condition: capitalize(row.condition_rating), notes: row.notes || '',
           photoUrl: row.photo_url, recordedByName: row.recorded_by_name };
}

function adaptDispute(row) {
  return { id: row.dispute_id, rentalId: row.rental_id, filedByName: row.filed_by_name,
           reason: REASON_LABELS[row.reason], details: row.details, claimedAmount: row.claimed_amount,
           status: row.status, compensationAwarded: row.compensation_awarded,
           resolutionNotes: row.resolution_notes || '', itemTitle: row.item_title,
           replacementValue: row.replacement_value, reports: row.reports.map(adaptReport) };
}

// Download everything the current visitor needs and keep it in `state`
async function loadAll() {
  const answers = await Promise.all([
    api('auth.php?action=me'),
    api('catalog.php?action=meta'),
    api('catalog.php?action=items')
  ]);
  const me = answers[0].user;
  const meta = answers[1];

  state.sessionUser = me ? adaptUser(me) : null;
  state.items = answers[2].items.map(adaptItem);

  TERMS.version = meta.terms.version_no;
  TERMS.effectiveDate = meta.terms.effective_date;
  TERMS.text = meta.terms.content;
  CATEGORIES = meta.categories.map(function (category) { return category.name; });
  CAMPUSES = meta.campuses;
  state.spots = meta.spots.map(function (spot) {
    return { id: spot.location_id, name: spot.spot_name, active: true };
  });

  state.rentals = [];
  state.users = [];
  state.disputes = [];
  state.termsLog = [];
  if (me && me.role === 'student') {
    state.rentals = (await api('rentals.php?action=mine')).rentals.map(adaptRental);
  }
  if (me && me.role === 'admin') {
    const adminAnswers = await Promise.all([
      api('admin.php?action=users'),
      api('admin.php?action=spots'),
      api('disputes.php?action=list'),
      api('admin.php?action=terms_log')
    ]);
    state.users = adminAnswers[0].users.map(adaptUser);
    state.spots = adminAnswers[1].spots.map(function (spot) {
      return { id: spot.location_id, name: spot.spot_name, active: Boolean(Number(spot.is_active)) };
    });
    state.disputes = adminAnswers[2].disputes.map(adaptDispute);
    state.termsLog = adminAnswers[3].log;
  }
}

// Download fresh data from the server, then redraw the page
async function refreshAndRender() {
  await loadAll();
  render();
}

// Run one button action: call the server, refresh, then show a message.
// `task` returns the success message to show (or nothing).
async function perform(task) {
  if (requestInProgress) {
    return;
  }
  requestInProgress = true;
  try {
    const message = await task();
    await refreshAndRender();
    if (message) {
      showToast(message);
    }
  } catch (error) {
    showToast(error.message, 'bad');
    try {
      await refreshAndRender();       // the data may have changed since the page was drawn
    } catch (refreshError) {
      // The server is unreachable; the toast above already says so
    }
  } finally {
    requestInProgress = false;
  }
}


/* =====================================================================
   3. SMALL HELPERS
   ===================================================================== */
function $(selector) {
  return document.querySelector(selector);
}

function findById(list, id) {
  return list.find(function (record) { return record.id === id; });
}

// The signed-in user, or null when browsing as a guest
function currentUser() {
  return state.sessionUser;
}

function isAdmin(user) {
  return Boolean(user) && user.role === 'admin';
}

// Which tabs this visitor may see
function tabsForUser(user) {
  if (!user) {
    return TABS_FOR_GUEST;
  }
  if (isAdmin(user)) {
    return TABS_FOR_ADMIN;
  }
  return TABS_FOR_STUDENT;
}

function formatPeso(amount) {
  return '₱' + Number(amount).toLocaleString('en-PH');
}

// Works for both dates ("2026-11-20") and date-times ("2026-11-20T14:30")
function formatDate(value) {
  if (!value) {
    return '—';
  }
  const text = String(value).replace(' ', 'T');
  const options = { dateStyle: 'medium' };
  if (text.length > 10) {
    options.timeStyle = 'short';
  }
  return new Date(text).toLocaleString('en-PH', options);
}

// Stops user-typed text from being treated as HTML
function escapeHtml(text) {
  const replacements = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(text === undefined || text === null ? '' : text)
    .replace(/[&<>"']/g, function (character) { return replacements[character]; });
}

function ownerRatingText(rating) {
  if (rating === null || rating === undefined) {
    return 'No reviews yet';
  }
  return '★ ' + Number(rating).toFixed(1);
}

function statusBadge(statusText) {
  let colorClass = '';
  if (GOOD_STATUSES.includes(statusText)) {
    colorClass = 'ok';
  } else if (WARNING_STATUSES.includes(statusText)) {
    colorClass = 'warn';
  } else if (BAD_STATUSES.includes(statusText)) {
    colorClass = 'bad';
  }
  return '<span class="badge ' + colorClass + '">' + escapeHtml(String(statusText).replace(/_/g, ' ')) + '</span>';
}

let toastTimer;
function showToast(message, kind) {
  const toast = $('#toast');
  toast.textContent = message;
  toast.className = 'show ' + (kind || '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { toast.className = ''; }, 3800);
}

// Shown when a form fails validation. Returning false keeps the modal open.
function rejectForm(message) {
  showToast(message, 'bad');
  return false;
}

function openModal(html) {
  $('#dlg').innerHTML = html;
  $('#dlg').showModal();
}

// <option> tags for the ACTIVE campus spots only (this enforces campus-only meetups)
function spotOptionsHtml() {
  return state.spots
    .filter(function (spot) { return spot.active; })
    .map(function (spot) { return '<option value="' + spot.id + '">' + escapeHtml(spot.name) + '</option>'; })
    .join('');
}

function conditionOptionsHtml() {
  return CONDITIONS.map(function (name) { return '<option>' + name + '</option>'; }).join('');
}

const CANCEL_BUTTON = '<button class="btn ghost" type="button" data-act="closeModal">Cancel</button>';

function daysBetween(startDate, endDate) {
  return Math.round((new Date(endDate) - new Date(startDate)) / 86400000);
}

// Current local time in the format <input type="datetime-local"> expects
function nowForDatetimeInput() {
  const offsetMs = new Date().getTimezoneOffset() * 60000;
  return new Date(Date.now() - offsetMs).toISOString().slice(0, 16);
}

// A link to an uploaded confirmation photo
function photoLink(photoUrl) {
  if (!photoUrl) {
    return '—';
  }
  return '<a href="' + escapeHtml(photoUrl) + '" target="_blank" rel="noopener">📷 View photo</a>';
}


/* =====================================================================
   4. VIEWS (functions that return HTML text)
   ===================================================================== */

/* ---------- Browse page ---------- */
function buildCatalogCards() {
  const filters = state.filters;
  const search = filters.search.toLowerCase();

  const matches = state.items.filter(function (item) {
    const categoryOk = !filters.category || item.category === filters.category;
    const availabilityOk = !filters.availability || item.status === filters.availability;
    const searchOk = (item.title + item.description).toLowerCase().includes(search);
    return categoryOk && availabilityOk && searchOk;
  });

  if (matches.length === 0) {
    return '<p class="empty">No items match. Clear a filter or search a different word.</p>';
  }
  return matches.map(buildItemCard).join('');
}

function buildItemCard(item) {
  // Work out whether the "Request to rent" button is usable, and what it says
  const viewer = currentUser();
  let buttonLabel = 'Request to rent';
  let buttonAction = 'openRequestForm';
  let canRequest = true;
  if (!viewer) {
    buttonLabel = 'Sign in to request';     // guests can browse but must sign in to act
    buttonAction = 'goToSignin';
  } else if (isAdmin(viewer)) {
    buttonLabel = 'Admins cannot rent';
    canRequest = false;
  } else if (item.ownerId === viewer.id) {
    buttonLabel = 'This is your listing';
    canRequest = false;
  } else if (item.status === 'Rented') {
    buttonLabel = 'Currently rented';
    canRequest = false;
  }

  return '<article class="card item">' +
    '<div class="row"><span class="ico" aria-hidden="true">' + (CATEGORY_ICONS[item.category] || '📦') + '</span>' +
      statusBadge(item.status) + '</div>' +
    '<p class="tag">' + escapeHtml(item.category) + '</p>' +
    '<h3>' + escapeHtml(item.title) + '</h3>' +
    '<p class="mut small">' + escapeHtml(item.description) + '</p>' +
    '<p class="mut small">Condition: ' + escapeHtml(item.conditionNotes) + '</p>' +
    '<dl class="money">' +
      '<div><dt>Per day</dt><dd>' + formatPeso(item.pricePerDay) + '</dd></div>' +
      '<div><dt>Deposit</dt><dd>' + formatPeso(item.depositAmount) + '</dd></div>' +
      '<div><dt>Replacement</dt><dd>' + formatPeso(item.replacementValue) + '</dd></div>' +
    '</dl>' +
    '<p class="small">Owner: ' + escapeHtml(item.ownerName) + ' · ' + ownerRatingText(item.ownerRating) + '</p>' +
    '<button class="btn" type="button" data-act="' + buttonAction + '" data-id="' + item.id + '" ' +
      (canRequest ? '' : 'disabled') + '>' + buttonLabel + '</button>' +
    '</article>';
}

// Sign in / sign up buttons shown in the browse banner to guests only
function buildGuestCallToAction() {
  if (currentUser()) {
    return '';
  }
  return '<div class="actions" style="margin-top:.8rem">' +
    '<button class="btn" type="button" style="background:var(--gold);border-color:var(--gold);color:#3d0000" data-act="goToSignin">Sign in</button>' +
    '<button class="btn ghost" type="button" style="color:#fff;border-color:#fff" data-act="goToSignup">Create account</button></div>';
}

function buildBrowsePage() {
  const filters = state.filters;
  const categoryOptions = CATEGORIES.map(function (name) {
    return '<option ' + (filters.category === name ? 'selected' : '') + '>' + escapeHtml(name) + '</option>';
  }).join('');
  const availabilityOptions = ['Available', 'Rented'].map(function (name) {
    return '<option ' + (filters.availability === name ? 'selected' : '') + '>' + name + '</option>';
  }).join('');

  return '<section class="hero"><h1>Borrow what you need. Lend what you don’t.</h1>' +
    '<p>IskoRENT is a campus-only marketplace for verified PUP Manila students. Rent calculators, ' +
    'lab gowns, books and drafting tools for a few days instead of buying them. Every exchange ' +
    'happens at an approved campus spot and is backed by photos, condition reports and a ' +
    'refundable deposit.</p>' + buildGuestCallToAction() + '</section>' +
    '<section aria-label="Catalog">' +
      '<form id="filter-form" class="filters" role="search">' +
        '<label>Search<input type="search" name="search" value="' + escapeHtml(filters.search) + '" placeholder="e.g. calculator"></label>' +
        '<label>Category<select name="category"><option value="">All categories</option>' + categoryOptions + '</select></label>' +
        '<label>Availability<select name="availability"><option value="">All</option>' + availabilityOptions + '</select></label>' +
      '</form>' +
      '<div class="grid" id="grid">' + buildCatalogCards() + '</div>' +
    '</section>';
}

/* ---------- Rental card pieces ---------- */

// Side-by-side handover vs. return condition reports (the dispute evidence).
// `reports` is the list of condition reports of ONE rental.
function buildConditionComparison(reports) {
  const handoverReport = reports.find(function (report) { return report.stage === 'handover'; });
  const returnReport = reports.find(function (report) { return report.stage === 'return'; });
  if (!handoverReport && !returnReport) {
    return '';
  }

  function buildRow(label, report) {
    if (!report) {
      return '<tr><th scope="row">' + label + '</th><td colspan="4" class="mut">Not recorded yet</td></tr>';
    }
    return '<tr><th scope="row">' + label + '</th>' +
      '<td>' + report.condition + '</td>' +
      '<td>' + (escapeHtml(report.notes) || '—') + '</td>' +
      '<td>' + photoLink(report.photoUrl) + '</td>' +
      '<td>' + escapeHtml(report.recordedByName) + '</td></tr>';
  }

  let verdict = '';
  if (handoverReport && returnReport) {
    const conditionGotWorse = CONDITIONS.indexOf(returnReport.condition) > CONDITIONS.indexOf(handoverReport.condition);
    if (conditionGotWorse) {
      verdict = '<p class="alert">Condition worsened: ' + handoverReport.condition + ' → ' + returnReport.condition + '.</p>';
    } else {
      verdict = '<p class="okmsg">No condition change between handover and return.</p>';
    }
  }

  return '<div class="scroll"><table><thead><tr><th>Stage</th><th>Condition</th><th>Notes</th>' +
    '<th>Photo</th><th>Recorded by</th></tr></thead><tbody>' +
    buildRow('Handover', handoverReport) + buildRow('Return', returnReport) +
    '</tbody></table></div>' + verdict;
}

function buildProgressSteps(rental) {
  const currentIndex = RENTAL_STEPS.indexOf(rental.status);
  if (currentIndex < 0) {
    return '';   // rejected / cancelled / disputed have no progress bar
  }
  const steps = RENTAL_STEPS.map(function (step, index) {
    let stepClass = '';
    if (index < currentIndex) {
      stepClass = 'done';
    } else if (index === currentIndex) {
      stepClass = 'cur';
    }
    return '<li class="' + stepClass + '">' + step.replace('_', ' ') + '</li>';
  }).join('');
  return '<ol class="steps" aria-label="Progress">' + steps + '</ol>';
}

function buildPaymentSummary(rental) {
  if (rental.payments.length === 0) {
    return '<p class="small">Estimated: fee ' + formatPeso(rental.rentalFee) +
           ' + deposit ' + formatPeso(rental.depositHeld) + ' (refundable).</p>';
  }
  const rows = rental.payments.map(function (payment) {
    return '<tr><td>' + payment.type + '</td><td>' + formatPeso(payment.amount) + '</td><td>' +
           statusBadge(payment.status) + '</td></tr>';
  }).join('');
  return '<div class="scroll"><table><thead><tr><th>Payment</th><th>Amount</th><th>Status</th></tr></thead>' +
         '<tbody>' + rows + '</tbody></table></div>';
}

function buildMeetupLines(rental) {
  return rental.meetups.map(function (meetup) {
    return '<p class="small">📍 ' + meetup.stage + ': ' + escapeHtml(meetup.spotName) +
           ' · ' + formatDate(meetup.scheduledAt) + ' ' + statusBadge(meetup.status) + '</p>';
  }).join('');
}

function buildLateNotice(rental) {
  if (!rental.returnedAt) {
    return '';
  }
  const returnedDate = rental.returnedAt.slice(0, 10);
  if (returnedDate <= rental.endDate) {
    return '';
  }
  return '<p class="alert">Returned ' + daysBetween(rental.endDate, returnedDate) + ' day(s) late.</p>';
}

// Decides which buttons to show. The SERVER already worked out what this student may do
// (rental.can), so the rules live in one place: api/rental_view.php.
function buildRentalActions(rental) {
  const buttons = [];
  const can = rental.can;

  function addButton(actionName, label, style, extraAttributes) {
    buttons.push('<button class="btn ' + (style || '') + '" type="button" data-act="' + actionName +
                 '" data-id="' + rental.id + '" ' + (extraAttributes || '') + '>' + label + '</button>');
  }
  function addWaitingNote(text) {
    buttons.push('<span class="mut small">' + text + '</span>');
  }

  // Step 1: owner reviews the request
  if (can.approve) {
    addButton('approveRequest', 'Approve request');
  }
  if (can.decline) {
    addButton('declineRequest', 'Decline', 'ghost');
  }
  if (can.cancel) {
    addButton('cancelRequest', 'Cancel request', 'ghost');
  }

  // Step 2: one student proposes a campus spot, the other agrees
  if (can.propose_meetup) {
    addButton('openScheduleForm', 'Propose handover spot');
  }
  if (can.agree_meetup) {
    addButton('agreeToMeetup', 'Agree to spot & time');
  }
  if (rental.status === 'approved' && !can.propose_meetup && !can.agree_meetup) {
    addWaitingNote('Waiting for the other student to agree.');
  }

  // Step 3: renter pays, then the handover is logged
  if (can.pay) {
    addButton('payFeeAndDeposit', 'Pay fee + deposit');
  }
  if (rental.status === 'meetup_agreed' && rental.payments.length === 0 && !can.pay) {
    addWaitingNote('Waiting for the renter to pay.');
  }
  if (can.log_handover) {
    addButton('openLogForm', 'Log handover', '', 'data-stage="handover"');
  }

  // Step 4: item is with the renter; log the return when it comes back
  if (can.log_return) {
    addButton('openLogForm', 'Log return', '', 'data-stage="return"');
  }

  // Step 5: owner settles and refunds the deposit
  if (can.settle) {
    addButton('settleRental', 'Settle & refund deposit');
  }

  // Either student can file a dispute while the rental is active
  if (can.dispute) {
    addButton('openDisputeForm', 'File dispute', 'danger');
  }

  // Step 6: after closing, each student can leave one review
  if (can.review) {
    addButton('openReviewForm', 'Rate & review');
  }

  return buttons.join('');
}

function buildRentalCard(rental) {
  const viewerIsRenter = rental.myRole === 'renter';
  const otherName = viewerIsRenter ? rental.ownerName : rental.renterName;

  // The other student's chat handle unlocks once the owner approves
  let chatLine = 'Messenger/social handle unlocks once the owner approves.';
  if (rental.otherHandle) {
    chatLine = 'Chat with ' + escapeHtml(otherName) + ': <strong>' + escapeHtml(rental.otherHandle) + '</strong>';
  }

  let disputeLine = '';
  if (rental.dispute) {
    disputeLine = '<p class="alert">Dispute (' + rental.dispute.reason + '): ' + rental.dispute.status;
    if (rental.dispute.status === 'resolved') {
      disputeLine += ' · compensation ' + formatPeso(rental.dispute.compensationAwarded);
    }
    disputeLine += '</p>';
  }

  const reviewLines = rental.reviews.map(function (review) {
    return '<p class="small">' + '★'.repeat(review.rating) + ' “' + escapeHtml(review.comment) + '” – ' +
           escapeHtml(review.reviewerName) + '</p>';
  }).join('');

  return '<article class="card rc">' +
    '<div class="row"><h3>' + escapeHtml(rental.itemTitle) + '</h3>' + statusBadge(rental.status) + '</div>' +
    '<p class="small mut">Renter: ' + escapeHtml(rental.renterName) + ' · Owner: ' + escapeHtml(rental.ownerName) +
      ' · ' + formatDate(rental.startDate) + ' to ' + formatDate(rental.endDate) + '</p>' +
    buildProgressSteps(rental) +
    '<p>' + chatLine + '</p>' +
    buildMeetupLines(rental) +
    buildPaymentSummary(rental) +
    buildConditionComparison(rental.reports) +
    buildLateNotice(rental) +
    disputeLine + reviewLines +
    '<div class="actions">' + buildRentalActions(rental) + '</div>' +
    '</article>';
}

/* ---------- Other pages ---------- */
function buildRentalsPage() {
  const myRentals = state.rentals.filter(function (rental) { return rental.myRole === 'renter'; });
  let content = '<p class="empty">No rentals yet. Open Browse items and request something.</p>';
  if (myRentals.length > 0) {
    content = myRentals.map(buildRentalCard).join('');
  }
  return '<h1>My rentals</h1>' + content;
}

function buildListingsPage() {
  const user = currentUser();
  const myItems = state.items.filter(function (item) { return item.ownerId === user.id; });
  const requestsOnMyItems = state.rentals.filter(function (rental) { return rental.myRole === 'owner'; });

  const categoryOptions = CATEGORIES.map(function (name) { return '<option>' + escapeHtml(name) + '</option>'; }).join('');
  const itemCards = myItems.map(function (item) {
    return '<article class="card"><div class="row"><h3>' + escapeHtml(item.title) + '</h3>' + statusBadge(item.status) + '</div>' +
      '<p class="mut small">' + formatPeso(item.pricePerDay) + '/day · deposit ' + formatPeso(item.depositAmount) +
      ' · replacement ' + formatPeso(item.replacementValue) + '</p></article>';
  }).join('');

  return '<h1>My listings</h1>' +
    '<div class="card"><h2>Post a new item</h2><form id="form-item">' +
      '<div class="grid2"><label>Title<input name="title" required maxlength="60"></label>' +
      '<label>Category<select name="category">' + categoryOptions + '</select></label></div>' +
      '<label>Description<textarea name="description" rows="2" required></textarea></label>' +
      '<label>Condition notes<input name="conditionNotes" required placeholder="e.g. slight scratch on the cover"></label>' +
      '<div class="grid2"><label>Price per day (₱)<input type="number" name="pricePerDay" min="1" required></label>' +
      '<label>Deposit (₱)<input type="number" name="depositAmount" min="0" required></label>' +
      '<label>Replacement value (₱)<input type="number" name="replacementValue" min="1" required></label></div>' +
      '<button class="btn" type="submit">Publish listing</button></form></div>' +
    '<h2 style="margin-top:1.5rem">Your items</h2><div class="grid">' +
      (itemCards || '<p class="empty">No listings yet.</p>') + '</div>' +
    '<h2 style="margin-top:1.5rem">Requests & rentals on your items</h2>' +
      (requestsOnMyItems.map(buildRentalCard).join('') || '<p class="empty">No requests yet.</p>');
}

function buildSigninPage() {
  return '<h1>Sign in</h1><div class="card"><form id="form-signin">' +
    '<label>PUP school email<input type="email" name="email" required autocomplete="username"></label>' +
    '<label>Password<input type="password" name="password" required autocomplete="current-password"></label>' +
    '<button class="btn" type="submit">Sign in</button></form>' +
    '<p style="margin-top:1rem"></p>' +
    '<button class="btn ghost" type="button" data-act="goToSignup">No account yet? Create one</button></div>';
}

function buildSignupPage() {
  const campusOptions = CAMPUSES.map(function (name) { return '<option>' + escapeHtml(name) + '</option>'; }).join('');
  return '<h1>Create your student account</h1><div class="card"><form id="form-signup">' +
    '<div class="grid2">' +
      '<label>Full name<input name="fullName" required autocomplete="name"></label>' +
      '<label>PUP school email<input type="email" name="email" required placeholder="name@pup.edu.ph"></label>' +
      '<label>Student ID number<input name="studentId" required placeholder="2023-01234-MN-0"></label>' +
      '<label>Campus<select name="campus">' + campusOptions + '</select></label>' +
      '<label>Password (8+ characters)<input type="password" name="password" minlength="8" required autocomplete="new-password"></label>' +
      '<label>Chat platform<select name="platform"><option>Messenger</option><option>Instagram</option><option>Telegram</option></select></label>' +
    '</div>' +
    '<label>Messenger / social handle<input name="handle" required placeholder="m.me/yourname"></label>' +
    '<details><summary>Read Terms of Service ' + escapeHtml(TERMS.version) + ' (effective ' + escapeHtml(TERMS.effectiveDate) + ')</summary>' +
      '<p class="small">' + escapeHtml(TERMS.text) + '</p></details>' +
    '<label class="chk"><input type="checkbox" name="acceptTerms" required> I accept the Terms of Service ' +
      escapeHtml(TERMS.version) + '. The version and time are recorded.</label>' +
    '<button class="btn" type="submit">Create account</button></form></div>';
}

function buildUsersPage() {
  const students = state.users.filter(function (user) { return user.role !== 'admin'; });
  const rows = students.map(function (user) {
    const isVerified = user.status === 'verified';
    return '<tr><td>' + escapeHtml(user.fullName) + '</td><td>' + escapeHtml(user.email) + '</td><td>' +
      escapeHtml(user.studentId) + '</td><td>' + escapeHtml(user.campus) + '</td><td>' + escapeHtml(user.handle) +
      '</td><td>' + statusBadge(user.status) + '</td><td><button class="btn ' + (isVerified ? 'ghost' : '') +
      '" type="button" data-act="toggleVerification" data-id="' + user.id + '">' + (isVerified ? 'Revoke' : 'Approve') +
      '</button></td></tr>';
  }).join('');
  return '<h1>Users & verification</h1><div class="card scroll"><table><thead><tr><th>Name</th><th>Email</th>' +
    '<th>Student ID</th><th>Campus</th><th>Handle</th><th>Status</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div>';
}

function buildSpotsPage() {
  const cards = state.spots.map(function (spot) {
    return '<article class="card row"><div><h3>' + escapeHtml(spot.name) + '</h3>' +
      statusBadge(spot.active ? 'Active' : 'Inactive') + '</div>' +
      '<button class="btn ghost" type="button" data-act="toggleSpot" data-id="' + spot.id + '">' +
      (spot.active ? 'Turn off' : 'Turn on') + '</button></article>';
  }).join('');
  return '<h1>Approved meetup spots</h1><p class="mut">Meetups can only be scheduled at active spots. ' +
    'Turning one off keeps past records.</p><div class="grid">' + cards + '</div>';
}

function buildDisputeCard(dispute) {
  let resolutionPart = '<p class="okmsg">Resolved: ' + formatPeso(dispute.compensationAwarded) + ' awarded. ' +
                       escapeHtml(dispute.resolutionNotes) + '</p>';
  if (dispute.status !== 'resolved') {
    resolutionPart = '<form id="form-resolve" data-id="' + dispute.id + '"><div class="grid2">' +
      '<label>Compensation (₱, max ' + formatPeso(dispute.replacementValue) + ')<input type="number" name="award" min="0" max="' +
        dispute.replacementValue + '" value="' + dispute.claimedAmount + '" required></label>' +
      '<label>Resolution notes<input name="notes" required></label></div>' +
      '<button class="btn" type="submit">Resolve dispute</button></form>';
  }

  return '<article class="card rc"><div class="row"><h3>' + escapeHtml(dispute.itemTitle) + ' · ' + dispute.reason + '</h3>' +
    statusBadge(dispute.status) + '</div>' +
    '<p class="small mut">Filed by ' + escapeHtml(dispute.filedByName) +
      ' · claim ' + formatPeso(dispute.claimedAmount) + ' · cap (replacement value) ' + formatPeso(dispute.replacementValue) + '</p>' +
    '<p>' + escapeHtml(dispute.details) + '</p>' +
    buildConditionComparison(dispute.reports) + resolutionPart + '</article>';
}

function buildDisputesPage() {
  const disputeCards = state.disputes.map(buildDisputeCard).join('');
  const logRows = state.termsLog.map(function (entry) {
    return '<tr><td>' + escapeHtml(entry.full_name) + '</td><td>' + escapeHtml(entry.version_no) +
      '</td><td>' + (entry.rental_id ? 'Rental #' + entry.rental_id : 'Sign-up') + '</td><td>' +
      formatDate(entry.accepted_at) + '</td></tr>';
  }).join('');
  return '<h1>Disputes</h1>' + (disputeCards || '<p class="empty">No disputes filed.</p>') +
    '<h2 style="margin-top:1.5rem">Terms acceptance log</h2><div class="card scroll"><table><thead><tr>' +
    '<th>Student</th><th>Version</th><th>Applies to</th><th>Accepted at</th></tr></thead><tbody>' + logRows + '</tbody></table></div>';
}

const PAGES = {
  browse: buildBrowsePage,
  rentals: buildRentalsPage,
  listings: buildListingsPage,
  signin: buildSigninPage,
  signup: buildSignupPage,
  users: buildUsersPage,
  spots: buildSpotsPage,
  disputes: buildDisputesPage
};


/* =====================================================================
   5. BUTTON ACTIONS  (one function per data-act name)
   Buttons that change data call the API through perform().
   ===================================================================== */
const ACTIONS = {

  /* ----- Navigation ----- */
  navigate: function (data) {
    state.tab = data.tab;
    render();
  },
  logout: function () {
    perform(async function () {
      await api('auth.php?action=signout', { method: 'POST' });
      state.tab = 'browse';
      return 'You have been signed out.';
    });
  },
  goToSignin: function () {
    state.tab = 'signin';
    render();
  },
  goToSignup: function () {
    state.tab = 'signup';
    render();
  },
  closeModal: function () {
    $('#dlg').close();
  },

  /* ----- Renter: request an item ----- */
  openRequestForm: function (data) {
    const item = findById(state.items, Number(data.id));
    if (!currentUser()) {
      ACTIONS.goToSignin();
      showToast('Please sign in to request an item.', 'bad');
      return;
    }
    if (currentUser().status !== 'verified') {
      showToast('Your account is pending verification by staff.', 'bad');
      return;
    }
    const today = nowForDatetimeInput().slice(0, 10);
    openModal('<form id="form-request" data-id="' + item.id + '">' +
      '<h2>Request: ' + escapeHtml(item.title) + '</h2>' +
      '<p class="mut">' + formatPeso(item.pricePerDay) + '/day · deposit ' + formatPeso(item.depositAmount) + '</p>' +
      '<div class="grid2"><label>Start date<input type="date" name="startDate" min="' + today + '" required></label>' +
      '<label>End date<input type="date" name="endDate" min="' + today + '" required></label></div>' +
      '<p id="estimate" class="alert">Select dates to see the total.</p>' +
      '<label class="chk"><input type="checkbox" name="acceptTerms" required> I accept the Terms of Service ' +
        escapeHtml(TERMS.version) + ' for this rental.</label>' +
      '<div class="actions"><button class="btn" type="submit">Send request</button>' + CANCEL_BUTTON + '</div></form>');
  },

  /* ----- Owner: approve / decline; renter: cancel ----- */
  approveRequest: function (data) {
    perform(async function () {
      await api('rentals.php?action=approve', { method: 'POST', body: { rentalId: Number(data.id) } });
      return 'Approved. Item marked Rented and chat handles unlocked.';
    });
  },
  declineRequest: function (data) {
    perform(async function () {
      await api('rentals.php?action=decline', { method: 'POST', body: { rentalId: Number(data.id) } });
      return 'Request declined.';
    });
  },
  cancelRequest: function (data) {
    perform(async function () {
      await api('rentals.php?action=cancel', { method: 'POST', body: { rentalId: Number(data.id) } });
      return 'Request cancelled.';
    });
  },

  /* ----- Meetup: propose, then the other student agrees ----- */
  openScheduleForm: function (data) {
    openModal('<form id="form-schedule" data-id="' + data.id + '"><h2>Propose handover</h2>' +
      '<label>Approved campus spot<select name="locationId">' + spotOptionsHtml() + '</select></label>' +
      '<label>Date and time<input type="datetime-local" name="scheduledAt" required></label>' +
      '<div class="actions"><button class="btn" type="submit">Propose</button>' + CANCEL_BUTTON + '</div></form>');
  },
  agreeToMeetup: function (data) {
    perform(async function () {
      await api('meetups.php?action=agree', { method: 'POST', body: { rentalId: Number(data.id) } });
      return 'Meetup agreed.';
    });
  },

  /* ----- Payment: fee and deposit are both held until the return ----- */
  payFeeAndDeposit: function (data) {
    perform(async function () {
      await api('rentals.php?action=pay', { method: 'POST', body: { rentalId: Number(data.id) } });
      return 'Fee and deposit recorded as held.';
    });
  },

  /* ----- Handover / return log (photo + condition report) ----- */
  openLogForm: function (data) {
    const isReturn = data.stage === 'return';
    let returnFields = '';
    if (isReturn) {
      returnFields = '<label>Approved campus spot<select name="locationId">' + spotOptionsHtml() + '</select></label>' +
        '<label>Return date and time<input type="datetime-local" name="scheduledAt" value="' + nowForDatetimeInput() + '" required></label>';
    }
    openModal('<form id="form-log" data-id="' + data.id + '" data-stage="' + data.stage + '">' +
      '<h2>' + (isReturn ? 'Log return' : 'Log handover') + '</h2>' + returnFields +
      '<label>Confirmation photo<input type="file" name="photo" accept="image/*" required></label>' +
      '<label>Item condition<select name="condition">' + conditionOptionsHtml() + '</select></label>' +
      '<label>Condition notes<textarea name="notes" rows="2" placeholder="Scratches, stains, missing parts…"></textarea></label>' +
      '<div class="actions"><button class="btn" type="submit">Save log</button>' + CANCEL_BUTTON + '</div></form>');
  },

  /* ----- Settle: normal ending, deposit refunded ----- */
  settleRental: function (data) {
    perform(async function () {
      await api('rentals.php?action=settle', { method: 'POST', body: { rentalId: Number(data.id) } });
      return 'Deposit refunded. Rental closed. You can now leave a review.';
    });
  },

  /* ----- Dispute ----- */
  openDisputeForm: function (data) {
    const rental = findById(state.rentals, Number(data.id));
    const reasonOptions = DISPUTE_REASONS.map(function (name) { return '<option>' + name + '</option>'; }).join('');
    openModal('<form id="form-dispute" data-id="' + rental.id + '"><h2>File a dispute</h2>' +
      '<label>Reason<select name="reason">' + reasonOptions + '</select></label>' +
      '<label>What happened?<textarea name="details" rows="3" required></textarea></label>' +
      '<label>Compensation claimed (₱)<input type="number" name="claim" min="0" value="0" required></label>' +
      '<p class="small mut">Claims are capped at the replacement value: ' + formatPeso(rental.replacementValue) + '.</p>' +
      buildConditionComparison(rental.reports) +
      '<div class="actions"><button class="btn danger" type="submit">Submit dispute</button>' + CANCEL_BUTTON + '</div></form>');
  },

  /* ----- Review ----- */
  openReviewForm: function (data) {
    const starOptions = [1, 2, 3, 4, 5].map(function (number) {
      return '<label><input type="radio" name="rating" value="' + number + '" required><span>' + '★'.repeat(number) + '</span></label>';
    }).join('');
    openModal('<form id="form-review" data-id="' + data.id + '"><h2>Rate your experience</h2>' +
      '<fieldset class="stars"><legend>Rating</legend>' + starOptions + '</fieldset>' +
      '<label>Comment<textarea name="comment" rows="3" required></textarea></label>' +
      '<div class="actions"><button class="btn" type="submit">Submit review</button>' + CANCEL_BUTTON + '</div></form>');
  },

  /* ----- Admin ----- */
  toggleVerification: function (data) {
    const user = findById(state.users, Number(data.id));
    const newStatus = user.status === 'verified' ? 'pending' : 'verified';
    perform(async function () {
      await api('admin.php?action=set_verification', { method: 'POST', body: { userId: user.id, status: newStatus } });
      return user.fullName + ' is now ' + newStatus + '.';
    });
  },
  toggleSpot: function (data) {
    perform(async function () {
      await api('admin.php?action=toggle_spot', { method: 'POST', body: { locationId: Number(data.id) } });
    });
  }
};


/* =====================================================================
   6. FORM HANDLERS  (run when a form is submitted)
   Each handler either
     - returns a success message (the page refreshes and shows it),
     - returns false after showing a validation message (the modal stays open), or
     - throws an Error when the server refuses (the message is shown and the modal stays open).
   ===================================================================== */
const FORM_HANDLERS = {

  // Renter sends a rental request (the server also logs the rental-specific terms acceptance)
  'form-request': async function (form, values) {
    if (values.endDate < values.startDate) {
      return rejectForm('End date must be on or after the start date.');
    }
    await api('rentals.php?action=request', { method: 'POST', body: {
      itemId: Number(form.dataset.id), startAt: values.startDate, endAt: values.endDate, acceptTerms: true
    } });
    state.tab = 'rentals';
    return 'Request sent. The owner will review it.';
  },

  // Sign in with school email and password
  'form-signin': async function (form, values) {
    const answer = await api('auth.php?action=signin', { method: 'POST', body: {
      email: values.email.trim(), password: values.password
    } });
    state.tab = tabsForUser(adaptUser(answer.user))[0];
    return 'Welcome, ' + answer.user.full_name + '.';
  },

  // New student account (starts as "pending" until an admin verifies it)
  'form-signup': async function (form, values) {
    if (!/^[^@\s]+@([a-z0-9-]+\.)*pup\.edu\.ph$/i.test(values.email)) {
      return rejectForm('Use your PUP school email ending in pup.edu.ph.');
    }
    if (!/^\d{4}-\d{5}-MN-\d$/i.test(values.studentId)) {
      return rejectForm('Student ID format: 2023-01234-MN-0.');
    }
    await api('auth.php?action=signup', { method: 'POST', body: {
      fullName: values.fullName.trim(), email: values.email.trim(), studentId: values.studentId.trim(),
      campus: values.campus, platform: values.platform, handle: values.handle.trim(),
      password: values.password, acceptTerms: true
    } });
    state.tab = 'browse';
    return 'Account created and signed in. It stays Pending until an admin verifies it.';
  },

  // Owner posts a new item
  'form-item': async function (form, values) {
    if (currentUser().status !== 'verified') {
      return rejectForm('Only verified students can list items.');
    }
    if (Number(values.replacementValue) < Number(values.depositAmount)) {
      return rejectForm('Replacement value must be at least the deposit.');
    }
    await api('catalog.php?action=create_item', { method: 'POST', body: {
      title: values.title.trim(), category: values.category, description: values.description.trim(),
      conditionNotes: values.conditionNotes.trim(), pricePerDay: Number(values.pricePerDay),
      depositAmount: Number(values.depositAmount), replacementValue: Number(values.replacementValue)
    } });
    return 'Listing published. It now appears in Browse.';
  },

  // Propose a handover meetup at an approved spot
  'form-schedule': async function (form, values) {
    await api('meetups.php?action=propose', { method: 'POST', body: {
      rentalId: Number(form.dataset.id), locationId: Number(values.locationId), scheduledAt: values.scheduledAt
    } });
    return 'Handover proposed. Waiting for the other student.';
  },

  // Handover or return: confirmation photo + condition report (sent as a file upload)
  'form-log': async function (form, values) {
    if (!form.elements.photo.files.length) {
      return rejectForm('Attach a confirmation photo.');
    }
    const stage = form.dataset.stage;
    const upload = new FormData(form);               // photo, condition, notes (+ spot and time for a return)
    upload.append('rentalId', form.dataset.id);
    upload.append('stage', stage);
    await api('meetups.php?action=log', { method: 'POST', formData: upload });
    return stage === 'return' ? 'Return logged. The owner can now settle.' : 'Handover logged.';
  },

  // File a dispute (the claim is capped at the item's replacement value)
  'form-dispute': async function (form, values) {
    const answer = await api('disputes.php?action=file', { method: 'POST', body: {
      rentalId: Number(form.dataset.id), reason: values.reason, details: values.details.trim(),
      claim: Math.max(0, Number(values.claim) || 0)
    } });
    if (answer.claim_capped) {
      return 'Claim capped at the replacement value (' + formatPeso(answer.replacement_value) + ').';
    }
    return 'Dispute filed. Staff will review the evidence.';
  },

  // Admin resolves a dispute (award is capped at the replacement value)
  'form-resolve': async function (form, values) {
    const answer = await api('disputes.php?action=resolve', { method: 'POST', body: {
      disputeId: Number(form.dataset.id), award: Math.max(0, Number(values.award) || 0), notes: values.notes.trim()
    } });
    return 'Resolved. Compensation ' + formatPeso(answer.award) + ' (capped at ' + formatPeso(answer.replacement_value) + ').';
  },

  // Star rating + comment about the other student
  'form-review': async function (form, values) {
    await api('reviews.php', { method: 'POST', body: {
      rentalId: Number(form.dataset.id), rating: Number(values.rating), comment: values.comment.trim()
    } });
    return 'Review submitted. Thank you!';
  }
};


/* =====================================================================
   7. EVENTS AND RENDER
   ===================================================================== */

// One click listener for every button that has data-act
document.addEventListener('click', function (event) {
  const button = event.target.closest('[data-act]');
  if (!button) {
    return;
  }
  const action = ACTIONS[button.dataset.act];
  if (action) {
    action(button.dataset);
  }
});

// One submit listener for every form
document.addEventListener('submit', async function (event) {
  event.preventDefault();
  const form = event.target;
  const handler = FORM_HANDLERS[form.id];
  if (!handler || requestInProgress) {
    return;
  }
  const publicForms = ['form-signin', 'form-signup'];
  if (!publicForms.includes(form.id) && !currentUser()) {
    showToast('Please sign in first.', 'bad');
    return;
  }

  requestInProgress = true;
  const submitButton = form.querySelector('[type="submit"]');
  if (submitButton) {
    submitButton.disabled = true;               // blocks a second click while the server is working
  }
  let succeeded = false;
  try {
    const result = await handler(form, Object.fromEntries(new FormData(form)));
    if (result !== false) {
      await refreshAndRender();
      showToast(result);
      succeeded = true;
    }
  } catch (error) {
    showToast(error.message, 'bad');
  } finally {
    requestInProgress = false;
    if (submitButton && !succeeded) {
      submitButton.disabled = false;
    }
  }
  if (succeeded && $('#dlg').open) {
    $('#dlg').close();
  }
});

// Live updates while typing: catalog filters and the rental price estimate
document.addEventListener('input', function (event) {
  const form = event.target.form;
  if (!form) {
    return;
  }

  if (form.id === 'filter-form') {
    state.filters = {
      search: form.elements.search.value,
      category: form.elements.category.value,
      availability: form.elements.availability.value
    };
    $('#grid').innerHTML = buildCatalogCards();
  }

  if (form.id === 'form-request') {
    const item = findById(state.items, Number(form.dataset.id));
    const startDate = form.elements.startDate.value;
    const endDate = form.elements.endDate.value;
    if (startDate) {
      form.elements.endDate.min = startDate;
    }
    if (startDate && endDate && endDate >= startDate) {
      const days = daysBetween(startDate, endDate) + 1;
      $('#estimate').textContent = days + ' day(s) × ' + formatPeso(item.pricePerDay) + ' = ' +
        formatPeso(days * item.pricePerDay) + ' fee + ' + formatPeso(item.depositAmount) + ' refundable deposit';
    } else {
      $('#estimate').textContent = 'Select valid dates to see the total.';
    }
  }
});

// Redraws the whole page from `state`
function render() {
  const user = currentUser();
  const allowedTabs = tabsForUser(user);
  if (!allowedTabs.includes(state.tab)) {
    state.tab = allowedTabs[0];
  }
  $('#tv').textContent = TERMS.version;

  // Navigation tabs, plus who is signed in and a log out button
  let navHtml = allowedTabs.map(function (tab) {
    return '<button type="button" data-act="navigate" data-tab="' + tab + '" ' +
           (tab === state.tab ? 'aria-current="page"' : '') + '>' + TAB_LABELS[tab] + '</button>';
  }).join('');
  if (user) {
    navHtml += '<button type="button" data-act="logout">Log out (' + escapeHtml(user.fullName) + ')</button>';
  }
  $('#nav').innerHTML = navHtml;

  // Reminder for accounts that are not verified yet
  let bannerHtml = '';
  if (user && user.status === 'pending' && !isAdmin(user)) {
    bannerHtml = '<p class="alert">Your account is pending verification. You can browse now. ' +
                 'Renting and listing unlock once an admin approves you.</p>';
  }
  $('#banner').innerHTML = bannerHtml;

  // The page itself
  $('#view').innerHTML = PAGES[state.tab]();
}

// First load: ask the server who is signed in and what is for rent
async function start() {
  $('#view').innerHTML = '<p class="empty">Loading…</p>';
  try {
    await loadAll();
    render();
  } catch (error) {
    $('#view').innerHTML = '<p class="alert">' + escapeHtml(error.message) + '</p>';
  }
}

start();
