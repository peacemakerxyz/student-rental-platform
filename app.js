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

// Which pages each kind of visitor can open. Guests can browse freely, but must
// sign in to act. A student is BOTH a renter and an owner with one account.
const PUBLIC_PAGES = ['howitworks', 'about', 'contact'];
const TABS_FOR_GUEST = ['browse', 'signin', 'signup', 'verify'].concat(PUBLIC_PAGES);
const TABS_FOR_STUDENT = ['browse', 'rentals', 'listings'].concat(PUBLIC_PAGES);
const TABS_FOR_ADMIN = ['users', 'spots', 'disputes'].concat(PUBLIC_PAGES);

const TAB_LABELS = {
  browse: 'Home',
  howitworks: 'How it works',
  about: 'About us',
  contact: 'Contact support',
  rentals: 'Requests',
  listings: 'Your items',
  signin: 'Log in',
  signup: 'Sign Up',
  verify: 'Verify email',
  users: 'Users & verification',
  spots: 'Meetup spots',
  disputes: 'Disputes & terms log'
};

// Small inline icons used by the design
const ICON_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
const ICONS = {
  menu: '<svg ' + ICON_ATTRS + ' width="24" height="24"><path d="M3 6h18M3 12h18M3 18h18"/></svg>',
  bell: '<svg ' + ICON_ATTRS + ' width="22" height="22"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
  plus: '<svg ' + ICON_ATTRS + ' width="20" height="20"><circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>',
  cart: '<svg ' + ICON_ATTRS + ' width="20" height="20"><path d="M3 4h2.2l2.2 10.2a1 1 0 0 0 1 .8h8.8a1 1 0 0 0 1-.8L20 8H6.2"/><circle cx="9.5" cy="19" r="1.3" fill="currentColor"/><circle cx="17" cy="19" r="1.3" fill="currentColor"/></svg>',
  search: '<svg ' + ICON_ATTRS + ' width="22" height="22"><circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/></svg>',
  pin: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z" fill="#7a1f1f"/><circle cx="12" cy="10" r="2.6" fill="#f5f0f7"/></svg>',
  eye: '<svg ' + ICON_ATTRS + ' width="20" height="20"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg ' + ICON_ATTRS + ' width="20" height="20"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.5 6.6C3.6 8.5 2 12 2 12s3.6 7 10 7a9.8 9.8 0 0 0 4.4-1M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>'
};

// Which badge color each status text gets
const GOOD_STATUSES = ['verified', 'completed', 'refunded', 'resolved', 'closed', 'Available',
  'Active', 'agreed', 'meetup_agreed', 'done'];
const WARNING_STATUSES = ['pending', 'open', 'held', 'requested', 'proposed', 'under_review'];
const BAD_STATUSES = ['Rented', 'declined', 'Inactive', 'disputed', 'rejected', 'cancelled', 'no_show'];


/* =====================================================================
   2. STATE AND TALKING TO THE SERVER
   ===================================================================== */
let state = {
  sessionUser: null,     // null = guest (not signed in)
  verifyEmail: '',       // email waiting for its 6-digit code
  tab: 'browse',
  supportTab: 'faq',
  filters: { search: '', rateType: '', campus: '', maxPrice: '', availability: '', freeOn: '', sort: 'recent' },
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
    const failure = new Error(data.error || 'Something went wrong.');
    failure.data = data;                                     // extra fields such as needsVerification
    throw failure;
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
  return {
    id: row.user_id, fullName: row.full_name, email: row.school_email, studentId: row.student_id_no,
    campus: row.campus, avatarUrl: row.avatar_url || null,
    handle: row.handle || '—', status: row.verification_status, role: row.role
  };
}

function adaptItem(row) {
  const rawDesc = String(row.description || '');
  const tagMatch = rawDesc.match(/(?:^|\n)Tags:\s*(.+)$/i);
  const tags = tagMatch ? tagMatch[1].trim() : '';
  const cleanDescription = tagMatch ? rawDesc.replace(/(?:^|\n)Tags:\s*.+$/i, '').trim() : rawDesc;
  return {
    id: row.item_id, category: row.category, tags: tags, ownerId: row.owner_id, ownerName: row.owner_name,
    ownerRating: row.owner_rating, ownerCampus: row.owner_campus, ownerAvatar: row.owner_avatar || null, title: row.title, description: cleanDescription,
    conditionNotes: row.condition_notes, pricePerDay: Number(row.price_per_day),
    allowHourly: Boolean(row.allow_hourly),
    pricePerHour: row.price_per_hour !== null ? Number(row.price_per_hour) : null,
    depositAmount: Number(row.deposit_amount),
    replacementValue: Number(row.replacement_value),
    photoUrl: row.photo_url || null,
    bookedSlots: Array.isArray(row.booked_slots) ? row.booked_slots : [],
    outNow: Boolean(row.out_now),
    outUntil: row.out_until || null,
    outUnit: row.out_unit || null,
    outOverdue: Boolean(row.out_overdue),
    nextBooked: row.next_booked || null,
    status: capitalize(row.status)
  };   // 'available' -> 'Available'
}

function adaptRental(row) {
  const isDaily = row.billing_unit === 'day';
  return {
    id: row.rental_id, itemId: row.item_id, itemTitle: row.item_title,
    ownerId: row.owner_id, ownerName: row.owner_name, renterId: row.renter_id, renterName: row.renter_name,
    billingUnit: row.billing_unit,
    startDate: isDaily ? row.start_at.slice(0, 10) : toLocalDateTime(row.start_at),
    // A daily rental ends at midnight AFTER its last day, so show the last day itself
    endDate: isDaily ? shiftDate(row.end_at.slice(0, 10), -1) : toLocalDateTime(row.end_at),
    rentalFee: row.rental_fee, depositHeld: row.deposit_held, replacementValue: row.replacement_value,
    status: row.status, returnedAt: toLocalDateTime(row.returned_at),
    myRole: row.my_role, otherHandle: row.other_handle, can: row.can,
    meetups: row.meetups.map(function (meetup) {
      return {
        id: meetup.meetup_id, stage: meetup.stage, spotName: meetup.spot_name,
        scheduledAt: toLocalDateTime(meetup.scheduled_at), status: meetup.status,
        photoUrl: meetup.confirmation_photo_url, proposedBy: meetup.proposed_by
      };
    }),
    payments: row.payments,
    reports: row.reports.map(adaptReport),
    dispute: row.dispute ? {
      id: row.dispute.dispute_id, reason: REASON_LABELS[row.dispute.reason], status: row.dispute.status,
      filedByRenter: Number(row.dispute.filed_by) === Number(row.renter_id),
      compensationAwarded: row.dispute.compensation_awarded
    } : null,
    reviews: row.reviews.map(function (review) {
      return {
        reviewerId: review.reviewer_id, reviewerName: review.reviewer_name,
        rating: review.rating, comment: review.comment
      };
    })
  };
}

function adaptReport(row) {
  return {
    stage: row.stage, condition: capitalize(row.condition_rating), notes: row.notes || '',
    photoUrl: row.photo_url, recordedByName: row.recorded_by_name
  };
}

function adaptDispute(row) {
  return {
    id: row.dispute_id, rentalId: row.rental_id, filedByName: row.filed_by_name,
    reason: REASON_LABELS[row.reason], details: row.details, claimedAmount: row.claimed_amount,
    status: row.status, compensationAwarded: row.compensation_awarded,
    resolutionNotes: row.resolution_notes || '', itemTitle: row.item_title,
    replacementValue: row.replacement_value, reports: row.reports.map(adaptReport),
    filedByRenter: Boolean(Number(row.filed_by_renter)), renterName: row.renter_name, ownerName: row.owner_name,
    depositHeld: row.deposit_held
  };
}

// Download everything the current visitor needs and keep it in `state`
async function loadAll() {
  const answers = await Promise.all([
    api('auth.php?action=me'),
    api('catalog.php?action=meta')
  ]);
  const me = answers[0].user;
  const meta = answers[1];

  state.sessionUser = me ? adaptUser(me) : null;
  // The catalog is for signed-in PUP students only; visitors get an empty list
  state.items = me ? (await api('catalog.php?action=items')).items.map(adaptItem) : [];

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

function avatarVisualHtml(user) {
  if (user && user.avatarUrl) {
    return '<img src="' + escapeHtml(user.avatarUrl) + '" alt="' + escapeHtml(user.fullName) +
      '" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block">';
  }
  const initials = user
    ? user.fullName.split(' ').map(function (part) { return part.charAt(0); }).slice(0, 2).join('').toUpperCase()
    : '';
  return escapeHtml(initials);
}

// A clickable student name that opens that student's profile
function userLinkHtml(userId, name) {
  return '<button type="button" class="userlink" data-act="openUserProfile" data-id="' + Number(userId) + '">' +
    escapeHtml(name) + '</button>';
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
  const dialog = $('#dlg');
  dialog.innerHTML = html;
  if (!dialog.open) {
    dialog.showModal();
  }
}

function closeDialogIfOpen() {
  const dialog = $('#dlg');
  if (dialog.open) {
    dialog.close();
  }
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

/* ---------- Home page (hero, filters, item cards) ---------- */
function buildCatalogCards() {
  if (!currentUser()) {
    return '<p class="empty" style="grid-column:1/-1">Items are visible to verified PUP students only. ' +
      '<a href="#" data-act="navigate" data-tab="signin">Log in</a> or ' +
      '<a href="#" data-act="navigate" data-tab="signup">sign up</a> with your PUP email to browse.</p>';
  }
  const filters = state.filters;
  const search = filters.search.toLowerCase().trim();
  const effectiveRate = function (it) { return it.pricePerDay > 0 ? it.pricePerDay : (it.pricePerHour || 0); };

  const matches = state.items.filter(function (item) {
    let rateOk = true;
    if (filters.rateType === 'daily') {
      rateOk = item.pricePerDay > 0;
    } else if (filters.rateType === 'hourly') {
      rateOk = Boolean(item.allowHourly);
    }

    const campusOk = !filters.campus || (item.ownerCampus || '') === filters.campus;

    let priceOk = true;
    const rate = effectiveRate(item);
    if (filters.maxPrice === 'under20') {
      priceOk = rate < 20;
    } else if (filters.maxPrice === '20to50') {
      priceOk = rate >= 20 && rate <= 50;
    } else if (filters.maxPrice === 'over50') {
      priceOk = rate > 50;
    }

    let availabilityOk = true;
    if (filters.availability === 'now') {
      availabilityOk = !item.outNow;
    } else if (filters.availability === 'out') {
      availabilityOk = item.outNow;
    }
    if (filters.freeOn) {
      availabilityOk = availabilityOk && isFreeOn(item, filters.freeOn);
    }
    const haystack = [item.title, item.description, item.tags, item.category, item.conditionNotes].join(' ').toLowerCase();
    const searchOk = !search || haystack.includes(search);
    return rateOk && campusOk && priceOk && availabilityOk && searchOk;
  });

  if (matches.length === 0) {
    return '<p class="empty" style="grid-column:1/-1">No items match. Clear a filter or search a different word.</p>';
  }

  // "Recent" shows the newest listing first
  if (filters.sort === 'priceLow') {
    matches.sort(function (first, second) { return effectiveRate(first) - effectiveRate(second); });
  } else if (filters.sort === 'priceHigh') {
    matches.sort(function (first, second) { return effectiveRate(second) - effectiveRate(first); });
  } else {
    matches.sort(function (first, second) { return second.id - first.id; });
  }
  return matches.map(buildItemCard).join('');
}

// One card, as designed: navy picture block, white info panel with name, location and price.
// Clicking a card opens the details (with the rental button).
function itemVisualHtml(item) {
  if (item.photoUrl) {
    return '<img src="' + escapeHtml(item.photoUrl) + '" alt="' + escapeHtml(item.title) + '" loading="lazy">';
  }
  return '<span aria-hidden="true">' + (CATEGORY_ICONS[item.category] || '📦') + '</span>';
}

// Short date for badges: "Dec 9", or "Dec 9, 4 PM" for hourly bookings
function shortDate(value, withTime) {
  const text = String(value).replace(' ', 'T');
  const options = { month: 'short', day: 'numeric' };
  if (withTime) {
    options.hour = 'numeric';
    options.minute = '2-digit';
  }
  return new Date(text.length <= 10 ? text + 'T00:00:00' : text).toLocaleString('en-PH', options);
}

// When a booking ends, as people say it: the last day for daily rentals, the end time for hourly ones
function bookingEndText(endAt, unit) {
  if (unit === 'day') {
    return shortDate(shiftDate(String(endAt).slice(0, 10), -1), false);
  }
  return shortDate(endAt, true);
}

// The badge on a card: what a renter needs to know right now
function availabilityBadge(item) {
  if (item.outNow) {
    const text = item.outOverdue ? 'Out · overdue' : 'Out until ' + bookingEndText(item.outUntil, item.outUnit);
    return '<span class="badge bad">' + escapeHtml(text) + '</span>';
  }
  if (item.nextBooked) {
    const text = 'Next booked: ' + shortDate(item.nextBooked.start_at, item.nextBooked.billing_unit === 'hour');
    return '<span class="badge warn">' + escapeHtml(text) + '</span>';
  }
  return '<span class="badge ok">Available</span>';
}

// Is the item free on this date ("YYYY-MM-DD")? Daily-only items need the whole day free;
// items that can be rented by the hour count as free if at least one hour is still open.
function isFreeOn(item, dateText) {
  if (item.outOverdue) {
    return false;                 // still with the last renter, so not free until it comes back
  }
  const dayStart = dateText + ' 00:00:00';
  const dayEnd = shiftDate(dateText, 1) + ' 00:00:00';
  const clash = item.bookedSlots
    .filter(function (s) { return s.start_at < dayEnd && s.end_at > dayStart; })
    .map(function (s) { return [s.start_at < dayStart ? dayStart : s.start_at, s.end_at > dayEnd ? dayEnd : s.end_at]; })
    .sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
  if (clash.length === 0) {
    return true;
  }
  if (!item.allowHourly) {
    return false;
  }
  // Hourly items: walk through the bookings and look for a gap in the day
  let coveredUntil = dayStart;
  for (let i = 0; i < clash.length; i++) {
    if (clash[i][0] > coveredUntil) {
      return true;
    }
    if (clash[i][1] > coveredUntil) {
      coveredUntil = clash[i][1];
    }
  }
  return coveredUntil < dayEnd;
}

function buildItemCard(item) {
  let priceLabel = formatPeso(item.pricePerDay) + '/DAY';
  if (item.allowHourly && item.pricePerDay <= 0) {
    priceLabel = formatPeso(item.pricePerHour) + '/HR';
  } else if (item.allowHourly) {
    priceLabel = formatPeso(item.pricePerHour) + '/HR · ' + formatPeso(item.pricePerDay) + '/DAY';
  }
  const chipLabel = item.tags ? item.tags.split(',')[0].trim() : (item.category && item.category !== 'General' ? item.category : (item.allowHourly ? 'Hourly / Daily' : 'Daily'));
  return '<article class="pcard" tabindex="0" data-act="openItemDetails" data-id="' + item.id + '">' +
    '<div class="imgblock">' + itemVisualHtml(item) +
    '<span class="chip">' + escapeHtml(chipLabel) + '</span>' + availabilityBadge(item) + '</div>' +
    '<div class="info"><h3>' + escapeHtml(item.title) + '</h3>' +
    '<div class="loc">' + ICONS.pin + '<span>' + escapeHtml(item.ownerCampus || 'PUP Manila') + '</span></div>' +
    '<div class="price">' + priceLabel + '</div>' +
    '<div class="sub">Deposit ' + formatPeso(item.depositAmount) + ' · ' + ownerRatingText(item.ownerRating) + '</div></div>' +
    '</article>';
}

// Decides whether the "Request to rent" button is usable, and what it says
function requestButtonInfo(item) {
  const viewer = currentUser();
  if (!viewer) {
    return { label: 'Sign in to request', action: 'goToSignin', enabled: true };
  }
  if (isAdmin(viewer)) {
    return { label: 'Admins cannot rent', action: 'openRequestForm', enabled: false };
  }
  if (item.ownerId === viewer.id) {
    return { label: 'This is your listing', action: 'openRequestForm', enabled: false };
  }
  // A booked item can still be requested for other dates; the server rejects only overlapping dates.
  return { label: 'Request to rent', action: 'openRequestForm', enabled: true };
}

// One booked slot as text. Daily rentals end at midnight after the last day, so show the last day itself.
function bookedSlotText(slot) {
  if (slot.billing_unit === 'day') {
    const first = String(slot.start_at).slice(0, 10);
    const last = shiftDate(String(slot.end_at).slice(0, 10), -1);
    return first === last ? formatDate(first) : formatDate(first) + ' → ' + formatDate(last);
  }
  return formatDate(slot.start_at) + ' → ' + formatDate(slot.end_at);
}

// List of upcoming booked dates/times, shown in item details and the request form
function bookedSlotsHtml(item) {
  if (!item.bookedSlots || item.bookedSlots.length === 0) {
    return '<p class="small mut">📅 No upcoming bookings yet. Any date is open.</p>';
  }
  const slotList = item.bookedSlots.map(function (s) {
    return '<li>' + bookedSlotText(s) + '</li>';
  }).join('');
  return '<div class="alert" style="margin:.6rem 0"><strong>📅 Already booked (pick a different date or time):</strong>' +
    '<ul style="margin:.35rem 0 0 1.2rem;padding:0">' + slotList + '</ul></div>';
}

function buildBrowsePage() {
  const filters = state.filters;
  const rateChoices = [['', 'All Rental Types'], ['daily', 'Daily'], ['hourly', 'Hourly']];
  const rateOptions = rateChoices.map(function (c) {
    return '<option value="' + c[0] + '" ' + (filters.rateType === c[0] ? 'selected' : '') + '>' + c[1] + '</option>';
  }).join('');
  const campusList = Array.from(new Set(CAMPUSES.concat(state.items.map(function (it) { return it.ownerCampus; }).filter(Boolean))));
  const campusOptions = campusList.map(function (name) {
    return '<option value="' + escapeHtml(name) + '" ' + (filters.campus === name ? 'selected' : '') + '>' + escapeHtml(name) + '</option>';
  }).join('');
  const priceChoices = [['', 'Any Price'], ['under20', 'Under ₱20'], ['20to50', '₱20 – ₱50'], ['over50', 'Over ₱50']];
  const priceOptions = priceChoices.map(function (c) {
    return '<option value="' + c[0] + '" ' + (filters.maxPrice === c[0] ? 'selected' : '') + '>' + c[1] + '</option>';
  }).join('');
  const availabilityChoices = [['', 'Any availability'], ['now', 'Available now'], ['out', 'Out right now']];
  const availabilityOptions = availabilityChoices.map(function (c) {
    return '<option value="' + c[0] + '" ' + (filters.availability === c[0] ? 'selected' : '') + '>' + c[1] + '</option>';
  }).join('');
  const today = nowForDatetimeInput().slice(0, 10);
  const sortChoices = [['recent', 'Recent'], ['priceLow', 'Price: low to high'], ['priceHigh', 'Price: high to low']];
  const sortOptions = sortChoices.map(function (choice) {
    return '<option value="' + choice[0] + '" ' + (filters.sort === choice[0] ? 'selected' : '') + '>' + choice[1] + '</option>';
  }).join('');

  return '<section class="hero2">' + buildTagline() +
    '<p class="lead">IskoRENT is a campus-only marketplace for verified PUP Manila students. Every exchange ' +
    'happens at an approved campus spot and is backed by photos, condition reports and a refundable deposit.</p></section>' +
    '<section class="catalog-wrap" aria-label="Catalog">' +
    '<form id="filter-form" class="filterbar" role="search">' +
    '<label class="searchpill"><span class="sr" style="position:absolute;left:-9999px">Search an item</span>' +
    '<input type="search" name="search" value="' + escapeHtml(filters.search) + '" placeholder="Search item or keyword">' + ICONS.search + '</label>' +
    '<select name="rateType" class="pillselect" aria-label="Rental Type">' + rateOptions + '</select>' +
    '<select name="campus" class="pillselect" aria-label="Campus"><option value="">All Campuses</option>' + campusOptions + '</select>' +
    '<select name="maxPrice" class="pillselect" aria-label="Price Range">' + priceOptions + '</select>' +
    '<select name="availability" class="pillselect" aria-label="Availability">' + availabilityOptions + '</select>' +
    '<label class="pillselect pilldate" title="Show only items free on this date">Free on' +
    '<input type="date" name="freeOn" min="' + today + '" value="' + escapeHtml(filters.freeOn) + '" aria-label="Free on date"></label>' +
    '<select name="sort" class="pillselect sq" aria-label="Sort by">' + sortOptions + '</select>' +
    '<button type="button" id="clear-filters-btn" class="btn ghost" style="padding:.5rem .9rem;font-size:.88rem;' +
    ((filters.search || filters.rateType || filters.campus || filters.maxPrice || filters.availability || filters.freeOn || filters.sort !== 'recent') ? '' : 'display:none') +
    '" data-act="clearFilters">Clear filters</button>' +
    '</form>' +
    '<div class="catalog" id="grid">' + buildCatalogCards() + '</div>' +
    '</section>';
}

// The two-line tagline used in the hero and the footer
function buildTagline() {
  return '<h1 class="tagline"><span class="t1">borrow what you need</span><span class="t2">lend what you don’t.</span></h1>';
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
  } else if (handoverReport && !returnReport) {
    verdict = '<p class="small mut">Handover logged by ' + escapeHtml(handoverReport.recordedByName) + '. If the condition or photo is inaccurate, file a dispute.</p>';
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
    let label = payment.type;
    // Say who still owes an unpaid award
    if (payment.type === 'compensation' && payment.status === 'pending' && rental.dispute) {
      const ownerOwes = rental.dispute.filedByRenter;
      const viewerOwes = ownerOwes ? rental.myRole === 'owner' : rental.myRole === 'renter';
      label += viewerOwes ? ' (you owe this)' : ' (owed to you)';
    }
    return '<tr><td>' + escapeHtml(label) + '</td><td>' + formatPeso(payment.amount) + '</td><td>' +
      statusBadge(payment.status) + '</td></tr>';
  }).join('');
  return '<div class="scroll"><table><thead><tr><th>Payment</th><th>Amount</th><th>Status</th></tr></thead>' +
    '<tbody>' + rows + '</tbody></table></div>';
}

function buildMeetupLines(rental) {
  return rental.meetups.map(function (meetup) {
    let proposerNote = '';
    if (meetup.stage === 'handover' && meetup.status === 'proposed' && meetup.proposedBy) {
      const proposerName = Number(meetup.proposedBy) === Number(rental.ownerId) ? rental.ownerName : rental.renterName;
      proposerNote = ' <span class="mut">(proposed by ' + escapeHtml(proposerName) + ')</span>';
    }
    return '<p class="small">📍 ' + meetup.stage + ': ' + escapeHtml(meetup.spotName) +
      ' · ' + formatDate(meetup.scheduledAt) + ' ' + statusBadge(meetup.status) + proposerNote + '</p>';
  }).join('');
}

function buildLateNotice(rental) {
  if (!rental.returnedAt) {
    if (rental.status === 'handed_over' && rental.endDate) {
      const endMs = new Date(rental.endDate.length <= 10 ? rental.endDate + 'T23:59:59' : rental.endDate).getTime();
      if (!Number.isNaN(endMs) && Date.now() > endMs) {
        return '<p class="alert">⚠️ Overdue: scheduled return (' + formatDate(rental.endDate) + ') has passed.</p>';
      }
    }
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
    addButton('cancelRequest', rental.status === 'approved' ? 'Cancel rental' : 'Cancel request', 'ghost');
  }

  // Step 2: one student proposes a campus spot, the other agrees or counter-proposes
  if (can.propose_meetup) {
    addButton('openScheduleForm', 'Propose handover spot');
  }
  if (can.agree_meetup) {
    addButton('agreeToMeetup', 'Agree to spot & time');
    addButton('openCounterScheduleForm', 'Counter-propose spot/time', 'ghost');
  }
  if (rental.status === 'approved' && !can.propose_meetup && !can.agree_meetup) {
    addWaitingNote('Waiting for the other student to agree or counter-propose.');
  }

  // Step 3: renter pays, then the handover is logged
  if (can.pay) {
    addButton('payFeeAndDeposit', 'Pay fee + deposit');
  }
  if (rental.status === 'meetup_agreed' && rental.payments.length === 0 && !can.pay) {
    addWaitingNote('Waiting for the renter to pay.');
  }
  if (can.log_handover) {
    addButton('openLogForm', 'Log handover (I gave the item)', '', 'data-stage="handover"');
  }
  if (rental.status === 'meetup_agreed' && rental.payments.length > 0 && !can.log_handover) {
    addWaitingNote('Waiting for the owner to log the handover.');
  }
  if (can.confirm_received) {
    addButton('confirmReceived', 'Confirm I received the item');
  }

  // Step 4: item is with the renter; owner inspects & logs the return when it comes back
  if (rental.status === 'handed_over') {
    if (can.log_return) {
      addButton('openLogForm', 'Log return', '', 'data-stage="return"');
    } else if (rental.myRole === 'owner') {
      addWaitingNote('Waiting for the renter to confirm receiving the item.');
    } else if (!can.confirm_received) {
      addWaitingNote('Waiting for the owner to inspect and log the return.');
    }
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
  const otherId = viewerIsRenter ? rental.ownerId : rental.renterId;

  // The other student's chat handle unlocks once the owner approves
  let chatLine = 'Messenger/social handle unlocks once the owner approves.';
  if (rental.otherHandle) {
    const rawHandle = String(rental.otherHandle);
    const handleOnly = rawHandle.includes(':') ? rawHandle.split(':').slice(1).join(':').trim() : rawHandle.trim();
    const href = /^https?:\/\//i.test(handleOnly) ? handleOnly : (/^m\.me\//i.test(handleOnly) ? 'https://' + handleOnly : '');
    const handleDisplay = href
      ? '<a href="' + escapeHtml(href) + '" target="_blank" rel="noopener"><strong>' + escapeHtml(rawHandle) + '</strong></a>'
      : '<strong>' + escapeHtml(rawHandle) + '</strong>';
    chatLine = 'Chat with ' + userLinkHtml(otherId, otherName) + ': ' + handleDisplay +
      ' <button type="button" class="btn ghost" style="padding:.2rem .6rem;font-size:.78rem;margin-left:.35rem" data-act="copyHandle" data-handle="' +
      escapeHtml(handleOnly) + '">Copy</button>';
  }

  let disputeLine = '';
  if (rental.dispute) {
    disputeLine = '<p class="alert">Dispute (' + rental.dispute.reason + '): ' + rental.dispute.status;
    if (rental.dispute.status === 'resolved') {
      const winner = rental.dispute.filedByRenter === viewerIsRenter ? 'you' : otherName;
      disputeLine += ' · ' + formatPeso(rental.dispute.compensationAwarded) + ' awarded to ' + escapeHtml(winner);
    }
    disputeLine += '</p>';
  }

  const reviewLines = rental.reviews.map(function (review) {
    return '<p class="small">' + '★'.repeat(review.rating) + ' “' + escapeHtml(review.comment) + '” – ' +
      userLinkHtml(review.reviewerId, review.reviewerName) + '</p>';
  }).join('');

  // Keep active/ongoing rentals expanded by default; collapse finished history
  const isFinished = ['closed', 'rejected', 'cancelled'].includes(rental.status);
  const openAttr = isFinished ? '' : ' open';

  return '<details class="card rc"' + openAttr + '>' +
    '<summary class="rc-summary">' +
    '<div class="row">' +
    '<h3>' + escapeHtml(rental.itemTitle) + '</h3>' +
    '<div class="rc-right">' +
    statusBadge(rental.status) +
    '<span class="rc-chevron" aria-hidden="true">▾</span>' +
    '</div>' +
    '</div>' +
    '<p class="small mut">Renter: ' + userLinkHtml(rental.renterId, rental.renterName) + ' · Owner: ' + userLinkHtml(rental.ownerId, rental.ownerName) +
    ' · ' + formatDate(rental.startDate) + ' to ' + formatDate(rental.endDate) + '</p>' +
    buildProgressSteps(rental) +
    '<p class="rc-chat" onclick="event.stopPropagation()">' + chatLine + '</p>' +
    '</summary>' +
    '<div class="rc-body">' +
    buildMeetupLines(rental) +
    buildPaymentSummary(rental) +
    buildConditionComparison(rental.reports) +
    buildLateNotice(rental) +
    disputeLine + reviewLines +
    '<div class="actions">' + buildRentalActions(rental) + '</div>' +
    '</div>' +
    '</details>';
}

/* ---------- Other pages ---------- */
function buildRentalsPage() {
  const myRentals = state.rentals.filter(function (rental) { return rental.myRole === 'renter'; });
  let content = '<p class="empty">No requests yet. Open Home and request something.</p>';
  if (myRentals.length > 0) {
    content = myRentals.map(buildRentalCard).join('');
  }
  return '<div class="wrap"><div class="pagehead"><h1>Requests</h1>' +
    '<p class="mut small">Items you asked to rent, and where each one stands.</p></div>' + content + '</div>';
}

// "Your items": your listings plus the requests other students sent for them
function buildListingsPage() {
  const user = currentUser();
  const myItems = state.items.filter(function (item) { return item.ownerId === user.id; });
  const requestsOnMyItems = state.rentals.filter(function (rental) { return rental.myRole === 'owner'; });

  // Nothing posted yet: the empty state from the design
  if (myItems.length === 0 && requestsOnMyItems.length === 0) {
    return '<div class="wrap"><section class="emptystate"><div class="circle">' + ICONS.cart + '</div>' +
      '<h2>Your cart is empty</h2>' +
      '<p>There’s nothing in your cart that you lent. Have some unused things you don’t use? Post it now and earn money on the side</p>' +
      '<button class="btn-post" type="button" data-act="openPostForm">' + ICONS.plus + '<span class="lbl">Post an item</span></button></section></div>';
  }

  const activeStatuses = ['approved', 'meetup_agreed', 'handed_over', 'returned', 'disputed'];
  const itemCards = myItems.map(function (item) {
    const rateText = item.allowHourly
      ? (item.pricePerDay > 0 ? formatPeso(item.pricePerDay) + '/day or ' + formatPeso(item.pricePerHour) + '/hr' : formatPeso(item.pricePerHour) + '/hr')
      : formatPeso(item.pricePerDay) + '/day';
    const hasActiveRental = item.status === 'Rented' || requestsOnMyItems.some(function (r) {
      return r.itemId === item.id && activeStatuses.includes(r.status);
    });
    const labelText = item.tags || (item.category && item.category !== 'General' ? item.category : 'General');
    return '<article class="card"><div class="row"><h3>' + escapeHtml(item.title) + '</h3>' + statusBadge(item.status) + '</div>' +
      '<p class="mut small">' + escapeHtml(labelText) + ' · ' + rateText + ' · deposit ' +
      formatPeso(item.depositAmount) + ' · replacement ' + formatPeso(item.replacementValue) + '</p>' +
      '<div class="actions" style="margin-top:.75rem">' +
      '<button class="btn ghost" type="button" data-act="openEditForm" data-id="' + item.id + '" data-locked="' +
      (hasActiveRental ? '1' : '') + '"' + (hasActiveRental ? ' title="Prices are locked while it has bookings"' : '') + '>Edit</button>' +
      '<button class="btn danger" type="button" data-act="removeListing" data-id="' + item.id + '" ' +
      (hasActiveRental ? 'disabled title="Cannot remove while rented or active"' : '') + '>Remove listing</button>' +
      '</div></article>';
  }).join('');

  return '<div class="wrap"><div class="pagehead"><h1>Your items</h1>' +
    '<button class="btn-post" type="button" data-act="openPostForm">' + ICONS.plus + '<span class="lbl">Post an item</span></button></div>' +
    '<div class="grid">' + (itemCards || '<p class="empty">No listings yet.</p>') + '</div>' +
    '<h2 style="margin-top:1.8rem">Requests & rentals on your items</h2>' +
    (requestsOnMyItems.map(buildRentalCard).join('') || '<p class="empty">No requests yet.</p>') + '</div>';
}

function buildSigninPage() {
  return '<div class="authpage"><div class="authcard">' + logoHtml('logo-auth') + '<h1>Welcome back, iskolars!</h1>' +
    '<p class="sub">Login to rent or check your listings</p>' +
    '<form id="form-signin">' +
    '<label>Email:<input type="email" name="email" required autocomplete="username" placeholder="email@iskolarngbayan.pup.edu.ph"></label>' +
    '<div><div class="labelrow"><label for="signin-password">Password:</label>' +
    '<button type="button" class="linkbtn" data-act="forgotPassword">Forgot password?</button></div>' +
    '<div class="pwfield"><input id="signin-password" type="password" name="password" required autocomplete="current-password" placeholder="********">' +
    '<button type="button" class="eye" data-act="togglePassword" data-target="signin-password" aria-label="Show password">' + ICONS.eyeOff + '</button></div></div>' +
    '<button class="btn" type="submit" style="margin-top:1.4rem">Log in</button></form>' +
    '<p class="altline">Don’t have an account? <button class="pill-gold sm" type="button" data-act="goToSignup">Sign Up</button></p>' +
    '</div></div>';
}

function buildVerifyPage() {
  if (!state.verifyEmail) {
    return buildSigninPage();
  }
  return '<div class="authpage"><div class="authcard verify">' + logoHtml('logo-auth') + '<h1>Check your PUP email</h1>' +
    '<p class="sub">We sent a 6-digit code to <strong>' + escapeHtml(state.verifyEmail) + '</strong>. It expires in 10 minutes.</p>' +
    '<form id="form-verify">' +
    '<label>6-digit code<input name="code" required inputmode="numeric" pattern="[0-9 ]{6,7}" maxlength="7" ' +
    'autocomplete="one-time-code" placeholder="123456"></label>' +
    '<button class="btn" type="submit" style="margin-top:1.2rem">Verify email</button></form>' +
    '<p class="altline"><u>No email yet?</u> <button class="pill-gold sm" type="button" data-act="resendCode">Send a new code</button></p>' +
    '<p class="small mut">After this, an admin will check your name and student ID before you can rent or list items.</p>' +
    '</div></div>';
}

function buildSignupPage() {
  const campusOptions = CAMPUSES.map(function (name) { return '<option>' + escapeHtml(name) + '</option>'; }).join('');
  return '<div class="authpage"><div class="authcard wide">' + logoHtml('logo-auth') + '<h1>Create your student account</h1>' +
    '<p class="sub">Verified PUP Manila students only. We email a 6-digit code to your PUP email to confirm it.</p><form id="form-signup">' +
    '<div class="grid2">' +
    '<label>Full name<input name="fullName" required autocomplete="name"></label>' +
    '<label>PUP school email<input type="email" name="email" required placeholder="email@iskolarngbayan.pup.edu.ph"></label>' +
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
    '<button class="btn" type="submit">Sign Up</button></form>' +
    '<p class="altline">Already have an account? <button class="pill-gold sm" type="button" data-act="goToSignin">Log in</button></p>' +
    '</div></div>';
}

// Pages for the links in the design that had no screen of their own
function buildHowItWorksPage() {
  const steps = [
    ['Browse', 'Filter the catalog by keyword, rental type (daily or hourly), PUP campus, price range, availability right now, or a date you need the item. Every listing shows its rates, refundable deposit, and the owner’s rating.'],
    ['Request', 'Choose your rental dates or hours and accept the Terms of Service. The owner reviews your request and approves or declines it.'],
    ['Agree on a campus spot', 'Once approved, one student proposes an approved campus meetup spot and time—and the other can either agree or counter-propose a better spot/time. Chat handles unlock upon approval.'],
    ['Pay and hand over', 'The renter pays the fee and refundable deposit, both held safely. At handover, the owner logs a confirmation photo and item condition report, and the renter confirms receiving the item.'],
    ['Inspect and return', 'At return, the owner inspects the item and logs the return photo and condition report so both reports can be compared side by side.'],
    ['Settle and review', 'The owner settles to refund the deposit and both students leave a rating. If an issue arises, either student can file a dispute for staff review.']
  ];
  return '<div class="wrap prose"><h1>How it works</h1>' +
    '<p>Renting on IskoRENT takes six simple steps.</p><ol class="steplist">' +
    steps.map(function (step) { return '<li><h3>' + step[0] + '</h3><p>' + step[1] + '</p></li>'; }).join('') + '</ol></div>';
}

function buildAboutPage() {
  return '<div class="wrap prose"><h1>About us</h1>' +
    '<p>IskoRENT is a web-based rental system for verified students of the Polytechnic University of the Philippines, Manila. ' +
    'It helps students rent and lend school essentials such as calculators, lab gowns, books and drafting tools, instead of buying ' +
    'things they only need for a few days.</p>' +
    '<p>Every exchange happens at an approved campus spot and is backed by photos, condition reports and a fully refundable deposit.</p>' +
    '<h2>Certified admins</h2>' +
    '<p>These admins verify new accounts and review disputes. You can reach them directly by email.</p>' +
    '<ul class="admin-list">' +
    CERTIFIED_ADMINS.map(function (admin) {
      return '<li><strong>' + escapeHtml(admin.name) + '</strong>' +
        '<a href="mailto:' + escapeHtml(admin.email) + '">' + escapeHtml(admin.email) + '</a></li>';
    }).join('') +
    '</ul></div>';
}

const CERTIFIED_ADMINS = [
  { name: 'Ederlyn Caparas', email: 'ederlynhcaparas@iskolarngbayan.pup.edu.ph' },
  { name: 'Miguel Garcia', email: 'miguelmgarcia@iskolarngbayan.pup.edu.ph' },
  { name: 'Nazareth Claire T. Fermin', email: 'nazarethclairetfermin@iskolarngbayan.pup.edu.ph' },
  { name: 'Miguel Ivan R. Avelino', email: 'miguelivanravelino@iskolarngbayan.pup.edu.ph' },
  { name: 'Nick Jenison D. Vinasoy', email: 'nickjenisondvinasoy@iskolarngbayan.pup.edu.ph' }
];

const SUPPORT_EMAIL = 'iskoRENT@gmail.com';
const SUPPORT_TOPICS = [
  'Item damaged',
  'Item lost',
  'Late return',
  'No-show',
  'Deposit problem',
  'Suspicious account or scam',
  'Bug or website problem',
  'Other'
];
const SUPPORT_FAQS = [
  ['How does IskoRENT work?', 'Verified PUP Manila students rent and lend items to each other. Owners post an item with photos, daily or hourly rates, and a deposit. Renters pick dates or time slots and send a request. After the owner approves, chat handles unlock, you agree on a campus meetup, pay the fee and deposit (held), and hand over the item with a confirmation photo and condition report. At return you do the same, the deposit is refunded, and you rate each other.'],
  ['Who can use IskoRENT?', 'Students with a PUP school email (@iskolarngbayan.pup.edu.ph / @pup.edu.ph) and valid student ID. A new account stays Pending until an admin verifies it, after which you can rent and post listings.'],
  ['How do I list an item?', 'Click Post an item in the top navigation bar, add a photo, category, tags, daily/hourly pricing, deposit, and replacement value. The item appears on Home right away, and you can edit or remove it any time from Your items.'],
  ['What is the deposit for?', 'It protects the owner. It is held safely while the item is rented out and refunded once the return inspection is completed and settled, unless a dispute is filed.'],
  ['What happens if my item comes back broken?', 'Open Requests or Your items and click File dispute on the affected rental, then choose Damage. The rental is marked Disputed and staff review the evidence: both condition reports, the handover and return confirmation photos, and the accepted terms. If confirmed, compensation is awarded up to the item’s replacement value.'],
  ['What if the owner takes my deposit and runs away with it?', 'The deposit is held—it is never handed directly to the owner at meetup, and is refunded after the return is settled. If the owner refuses to settle or files an unfair damage claim, click File dispute on the rental. Your return confirmation photo and condition report serve as proof, or you can report the issue to ' + SUPPORT_EMAIL + '.'],
  ['What if the renter is late, loses my item or does not show up?', 'Click File dispute on the rental and choose Late Return, Loss, or No-Show. The rental is marked Disputed and reviewed by IskoRENT staff using the condition reports, confirmation photos, and accepted terms.'],
  ['Where do we meet?', 'At approved PUP Manila campus spots (such as CEA, COC, or ITECH). Either student proposes a spot and time on the rental card, and the other can agree or counter-propose until both confirm.'],
  ['Why are the photo and condition report required?', 'They serve as objective proof of the item’s condition before and after the rental. Logging them at handover and return protects both the owner and the renter if a dispute arises.']
];

function buildSupportDraft(values) {
  const topic = values.topic || SUPPORT_TOPICS[0];
  const ref = (values.ref || '').trim() || 'n/a';
  const name = (values.name || '').trim();
  const email = (values.email || '').trim();
  const details = (values.details || '').trim();
  return {
    subject: 'IskoRENT report: ' + topic,
    body: 'Topic: ' + topic + '\nItem or rental: ' + ref + '\nName: ' + name + '\nSchool email: ' + email + '\n\nWhat happened:\n' + details
  };
}

function buildContactPage() {
  const user = currentUser();
  const activeSub = state.supportTab === 'report' ? 'report' : 'faq';

  const tabsHtml = '<div class="support-tabs" role="tablist">' +
    '<button type="button" class="support-tab ' + (activeSub === 'faq' ? 'on' : '') + '" data-act="setSupportTab" data-sub="faq">Help and FAQs</button>' +
    '<button type="button" class="support-tab ' + (activeSub === 'report' ? 'on' : '') + '" data-act="setSupportTab" data-sub="report">Report a problem</button>' +
    '</div>';

  let panelHtml = '';
  if (activeSub === 'report') {
    const topicOptions = SUPPORT_TOPICS.map(function (t) {
      return '<option value="' + escapeHtml(t) + '">' + escapeHtml(t) + '</option>';
    }).join('');
    panelHtml = '<form id="form-support" class="support-panel support-form">' +
      '<h2>Report a problem</h2>' +
      '<p class="mut small">Your report goes to <strong>' + SUPPORT_EMAIL + '</strong>. Add what happened, and include the item or rental name so we can find it.</p>' +
      '<div class="grid2">' +
      '<label>Your name<input name="name" value="' + escapeHtml(user ? user.fullName : '') + '" required placeholder="e.g. Juan Dela Cruz"></label>' +
      '<label>School email<input type="email" name="email" value="' + escapeHtml(user ? user.email : '') + '" required placeholder="you@iskolarngbayan.pup.edu.ph"></label>' +
      '</div>' +
      '<label>What is this about?<select name="topic">' + topicOptions + '</select></label>' +
      '<label>Item or rental (optional)<input name="ref" placeholder="e.g. Scientific calculator"></label>' +
      '<label>What happened?<textarea name="details" rows="5" required placeholder="Describe the issue clearly..."></textarea></label>' +
      '<div class="support-actions">' +
      '<button class="btn" type="submit">Send report by email</button>' +
      '<button class="btn gold" type="button" data-act="openSupportGmail">Open in Gmail</button>' +
      '</div>' +
      '<p class="small mut" style="margin-top:.85rem">If nothing opens, write to <a href="mailto:' + SUPPORT_EMAIL + '">' + SUPPORT_EMAIL + '</a> directly.</p>' +
      '</form>';
  } else {
    const faqItems = SUPPORT_FAQS.map(function (entry) {
      return '<details class="faq-item"><summary>' + escapeHtml(entry[0]) + '</summary><p>' + escapeHtml(entry[1]) + '</p></details>';
    }).join('');
    panelHtml = '<div class="support-panel">' +
      '<h2>Frequently asked questions</h2>' +
      '<div class="faq-list">' + faqItems + '</div>' +
      '<div class="alert" style="margin-top:1.15rem">Still stuck? <button type="button" class="linkbtn" style="font-weight:700;text-decoration:underline" data-act="setSupportTab" data-sub="report">Report a problem</button> or email <a href="mailto:' + SUPPORT_EMAIL + '"><strong>' + SUPPORT_EMAIL + '</strong></a>.</div>' +
      '</div>';
  }

  return '<div class="wrap support-wrap">' +
    '<h1>Contact support</h1>' +
    '<p class="support-lead">Need help or want to report something? Pick one.</p>' +
    tabsHtml +
    panelHtml +
    '</div>';
}

function buildUsersPage() {
  const students = state.users.filter(function (user) { return user.role !== 'admin'; });
  const rows = students.map(function (user) {
    const button = function (label, status, style) {
      return '<button class="btn ' + style + '" type="button" data-act="setVerification" data-id="' + user.id +
        '" data-status="' + status + '">' + label + '</button>';
    };
    let actions = '';
    if (user.status === 'verified') {
      actions = button('Revoke', 'pending', 'ghost');
    } else if (user.status === 'declined') {
      actions = button('Approve', 'verified', '') +
        '<button class="btn ghost" type="button" data-act="deleteUser" data-id="' + user.id + '" ' +
        'title="Frees this email and student ID so the real student can sign up">Remove account</button>';
    } else {
      actions = button('Approve', 'verified', '') + button('Decline', 'declined', 'danger');
    }
    return '<tr><td>' + userLinkHtml(user.id, user.fullName) + '</td><td>' + escapeHtml(user.email) + '</td><td>' +
      escapeHtml(user.studentId) + '</td><td>' + escapeHtml(user.campus) + '</td><td>' + escapeHtml(user.handle) +
      '</td><td>' + statusBadge(user.status) + '</td><td><div class="verify-actions">' + actions + '</div></td></tr>';
  }).join('');
  return '<div class="wrap"><h1>Users & verification</h1><div class="card scroll"><table><thead><tr><th>Name</th><th>Email</th>' +
    '<th>Student ID</th><th>Campus</th><th>Handle</th><th>Status</th><th></th></tr></thead><tbody>' + rows + '</tbody></table></div></div>';
}

function buildSpotsPage() {
  const cards = state.spots.map(function (spot) {
    return '<article class="card row"><div><h3>' + escapeHtml(spot.name) + '</h3>' +
      statusBadge(spot.active ? 'Active' : 'Inactive') + '</div>' +
      '<button class="btn ghost" type="button" data-act="toggleSpot" data-id="' + spot.id + '">' +
      (spot.active ? 'Turn off' : 'Turn on') + '</button></article>';
  }).join('');
  return '<div class="wrap"><h1>Approved meetup spots</h1><p class="mut">Meetups can only be scheduled at active spots. ' +
    'Turning one off keeps past records.</p>' +
    '<form id="form-add-spot" class="card" style="margin-bottom:1.2rem">' +
    '<div class="grid2">' +
    '<label>New campus spot name<input name="spotName" maxlength="100" required placeholder="e.g. North Wing Lobby"></label>' +
    '<label>Campus<select name="campus">' + CAMPUSES.map(function (c) { return '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + '</option>'; }).join('') + '</select></label>' +
    '</div>' +
    '<button class="btn" type="submit">Add meetup spot</button>' +
    '</form>' +
    '<div class="grid">' + cards + '</div></div>';
}

function buildDisputeCard(dispute) {
  // The award always goes to whoever filed the dispute
  const winnerName = dispute.filedByRenter ? dispute.renterName : dispute.ownerName;
  const payerNote = dispute.filedByRenter
    ? 'Filed by the renter. The renter gets their full deposit back, and any amount you award is owed to them by the owner (' +
    escapeHtml(dispute.ownerName) + '). Award 0 if the renter is not in the right.'
    : 'Filed by the owner. Any amount you award is paid to the owner from the renter’s deposit (' +
    formatPeso(dispute.depositHeld || 0) + ') first; the rest is owed by the renter (' + escapeHtml(dispute.renterName) +
    '). Award 0 to refund the whole deposit.';
  let resolutionPart = '<p class="okmsg">Resolved: ' + formatPeso(dispute.compensationAwarded) + ' awarded to ' +
    escapeHtml(winnerName) + '. ' + escapeHtml(dispute.resolutionNotes) + '</p>';
  if (dispute.status !== 'resolved') {
    resolutionPart = '<p class="alert small">' + payerNote + ' If the item was never handed over, the rental fee is refunded too.</p>' +
      '<form id="form-resolve" data-id="' + dispute.id + '"><div class="grid2">' +
      '<label>Award to ' + escapeHtml(winnerName) + ' (₱, max ' + formatPeso(dispute.replacementValue) + ')<input type="number" name="award" min="0" max="' +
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
  return '<div class="wrap"><h1>Disputes</h1>' + (disputeCards || '<p class="empty">No disputes filed.</p>') +
    '<h2 style="margin-top:1.5rem">Terms acceptance log</h2><div class="card scroll"><table><thead><tr>' +
    '<th>Student</th><th>Version</th><th>Applies to</th><th>Accepted at</th></tr></thead><tbody>' + logRows + '</tbody></table></div></div>';
}

const PAGES = {
  howitworks: buildHowItWorksPage,
  about: buildAboutPage,
  contact: buildContactPage,
  browse: buildBrowsePage,
  rentals: buildRentalsPage,
  listings: buildListingsPage,
  signin: buildSigninPage,
  signup: buildSignupPage,
  verify: buildVerifyPage,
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
    closeDialogIfOpen();
    state.tab = data.tab;
    render();
    window.scrollTo(0, 0);
  },
  logout: function () {
    closeDialogIfOpen();
    perform(async function () {
      await api('auth.php?action=signout', { method: 'POST' });
      state.tab = 'browse';
      return 'You have been signed out.';
    });
  },
  goToSignin: function () {
    ACTIONS.navigate({ tab: 'signin' });
  },
  goToSignup: function () {
    ACTIONS.navigate({ tab: 'signup' });
  },
  resendCode: function () {
    perform(async function () {
      await api('auth.php?action=resend_code', { method: 'POST', body: { email: state.verifyEmail } });
      return 'If that email is waiting for a code, a new one was sent.';
    });
  },
  confirmReceived: function (data) {
    perform(async function () {
      await api('meetups.php?action=confirm_received', { method: 'POST', body: { rentalId: Number(data.id) } });
      return 'Thanks. You confirmed that you received the item.';
    });
  },
  setSupportTab: function (data) {
    state.supportTab = data.sub === 'report' ? 'report' : 'faq';
    render();
  },
  openSupportGmail: function () {
    const form = document.getElementById('form-support');
    if (!form || !form.reportValidity()) {
      return;
    }
    const draft = buildSupportDraft(Object.fromEntries(new FormData(form)));
    const url = 'https://mail.google.com/mail/?view=cm&fs=1&to=' + encodeURIComponent(SUPPORT_EMAIL) +
      '&su=' + encodeURIComponent(draft.subject) + '&body=' + encodeURIComponent(draft.body);
    window.open(url, '_blank', 'noopener');
  },
  closeModal: function () {
    closeDialogIfOpen();
  },

  /* ----- Item details (opens when a card is clicked) ----- */
  openItemDetails: function (data) {
    const item = findById(state.items, Number(data.id));
    const request = requestButtonInfo(item);
    openModal('<div class="detail"><div class="imgblock">' + itemVisualHtml(item) + '</div>' +
      '<div class="row"><h2 style="margin:0">' + escapeHtml(item.title) + '</h2>' + availabilityBadge(item) + '</div>' +
      '<p class="tag">' + escapeHtml(item.tags || (item.category !== 'General' ? item.category : 'Campus Item')) + ' · ' + ICONS.pin.replace('width="18" height="18"', 'width="14" height="14" style="display:inline;vertical-align:-2px"') +
      ' ' + escapeHtml(item.ownerCampus || 'PUP Manila') + '</p>' +
      '<p>' + escapeHtml(item.description) + '</p>' +
      '<p class="mut small">Condition: ' + escapeHtml(item.conditionNotes) + '</p>' +
      '<dl class="money">' +
      (item.pricePerDay > 0 ? '<div><dt>Per day</dt><dd>' + formatPeso(item.pricePerDay) + '</dd></div>' : '') +
      (item.allowHourly ? '<div><dt>Per hour</dt><dd>' + formatPeso(item.pricePerHour) + '</dd></div>' : '') +
      '<div><dt>Deposit</dt><dd>' + formatPeso(item.depositAmount) + '</dd></div>' +
      '<div><dt>Replacement</dt><dd>' + formatPeso(item.replacementValue) + '</dd></div>' +
      '</dl>' +
      '<p class="small owner-line">Owner: <button type="button" class="avatar avatar-sm" data-act="openUserProfile" data-id="' + item.ownerId +
      '" title="View profile: ' + escapeHtml(item.ownerName) + '">' +
      avatarVisualHtml({ avatarUrl: item.ownerAvatar, fullName: item.ownerName }) + '</button>' +
      userLinkHtml(item.ownerId, item.ownerName) + ' · ' + ownerRatingText(item.ownerRating) + '</p>' +
      bookedSlotsHtml(item) +
      '<div class="actions"><button class="btn" type="button" data-act="' + request.action + '" data-id="' + item.id + '" ' +
      (request.enabled ? '' : 'disabled') + '>' + request.label + '</button>' + CANCEL_BUTTON.replace('Cancel', 'Close') + '</div></div>');
  },

  /* ----- Header menu, chats, terms ----- */
  openMenu: function () {
    const user = currentUser();
    const links = tabsForUser(user).filter(function (tab) { return tab !== 'signin' && tab !== 'signup'; });
    const buttons = links.map(function (tab) {
      return '<button type="button" data-act="navigate" data-tab="' + tab + '">' + TAB_LABELS[tab] + '</button>';
    }).join('');
    openModal('<h2>Menu</h2><div class="menulist">' + buttons +
      '<button type="button" data-act="openTerms">Terms and services</button>' +
      '<button type="button" data-act="logout">Log out</button></div>');
  },
  openNotifications: function () {
    const items = buildNotificationItems();
    let content = '<p class="empty">No notifications yet. Rental requests, approvals, meetups, and updates appear here.</p>';
    if (items.length > 0) {
      content = items.map(function (note) {
        return '<div class="chatrow" style="align-items:center">' +
          '<div><strong>' + escapeHtml(note.title) + '</strong><br>' +
          '<span class="mut small">' + escapeHtml(note.detail) + '</span></div>' +
          '<button class="btn ghost" style="padding:.3rem .7rem;font-size:.82rem" type="button" data-act="navigate" data-tab="' + note.tab + '">View</button>' +
          '</div>';
      }).join('');
    }
    openModal('<h2>Notifications</h2>' + content + '<div class="actions" style="margin-top:1rem">' + CANCEL_BUTTON.replace('Cancel', 'Close') + '</div>');
  },
  openTerms: function () {
    openModal('<h2>Terms and services</h2><p class="small mut">Version ' + escapeHtml(TERMS.version) + ' · effective ' +
      escapeHtml(TERMS.effectiveDate) + '</p><p>' + escapeHtml(TERMS.text) + '</p><div class="actions">' +
      CANCEL_BUTTON.replace('Cancel', 'Close') + '</div>');
  },
  forgotPassword: function () {
    showToast('Password reset is not available yet. Please ask IskoRENT staff to reset it for you.');
  },
  togglePassword: function (data) {
    const input = document.getElementById(data.target);
    const button = document.querySelector('[data-act=togglePassword][data-target="' + data.target + '"]');
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    button.innerHTML = showing ? ICONS.eyeOff : ICONS.eye;
    button.setAttribute('aria-label', showing ? 'Show password' : 'Hide password');
  },

  /* ----- Quality-of-Life & Profile Actions ----- */
  clearFilters: function () {
    state.filters = { search: '', rateType: '', campus: '', maxPrice: '', availability: '', freeOn: '', sort: 'recent' };
    render();
  },
  copyHandle: function (data) {
    const text = data.handle || '';
    if (!text) {
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        showToast('Copied "' + text + '" to clipboard.');
      }).catch(function () {
        showToast('Handle: ' + text);
      });
    } else {
      showToast('Handle: ' + text);
    }
  },
  removeAvatar: function () {
    perform(async function () {
      await api('profile.php?action=remove_avatar', { method: 'POST' });
      closeDialogIfOpen();
      return 'Profile picture removed.';
    });
  },
  // Opens ANOTHER student's profile (your own opens the editable profile instead)
  openUserProfile: async function (data) {
    const viewer = currentUser();
    const userId = Number(data.id);
    if (!viewer) {
      showToast('Sign in to view student profiles.', 'bad');
      return;
    }
    if (userId === viewer.id) {
      ACTIONS.openProfile();
      return;
    }
    openModal('<div><p class="mut">Loading profile…</p></div>');
    let profile;
    try {
      profile = await api('user.php?id=' + userId);
    } catch (error) {
      closeDialogIfOpen();
      showToast(error.message, 'bad');
      return;
    }
    const person = { fullName: profile.full_name, avatarUrl: profile.avatar_url };
    const isStaffProfile = profile.role === 'admin';
    const ratingText = profile.rating === null
      ? 'No reviews yet'
      : '★ ' + profile.rating.toFixed(1) + ' (' + profile.review_count + ' review' + (profile.review_count === 1 ? '' : 's') + ')';

    const stats =
      '<dl class="money" style="margin-top:.8rem">' +
      '<div><dt>Campus</dt><dd>' + escapeHtml(profile.campus) + '</dd></div>' +
      '<div><dt>Member since</dt><dd>' + escapeHtml(formatDate(String(profile.joined).slice(0, 10))) + '</dd></div>' +
      (isStaffProfile ? '<div><dt>Role</dt><dd>Staff</dd></div>' :
        '<div><dt>Rating</dt><dd>' + escapeHtml(ratingText) + '</dd></div>' +
        '<div><dt>Completed rentals</dt><dd>' + (profile.closed_as_owner + profile.closed_as_renter) + '</dd></div>') +
      (profile.email ? '<div><dt>Email</dt><dd>' + escapeHtml(profile.email) + '</dd></div>' : '') +
      (profile.student_id ? '<div><dt>Student / Staff ID</dt><dd>' + escapeHtml(profile.student_id) + '</dd></div>' : '') +
      '</dl>';

    let listingsHtml = '';
    if (!isStaffProfile) {
      listingsHtml = '<h3 style="margin:1rem 0 .4rem">Listings</h3>';
      if (profile.listings.length === 0) {
        listingsHtml += '<p class="small mut">No active listings.</p>';
      } else {
        listingsHtml += '<ul class="plist">' + profile.listings.map(function (listing) {
          let price = formatPeso(listing.price_per_day) + '/day';
          if (listing.allow_hourly && listing.price_per_day <= 0) {
            price = formatPeso(listing.price_per_hour) + '/hr';
          } else if (listing.allow_hourly) {
            price += ' · ' + formatPeso(listing.price_per_hour) + '/hr';
          }
          return '<li><button type="button" class="plist-item" data-act="openItemDetails" data-id="' + listing.item_id + '">' +
            '<span>' + escapeHtml(listing.title) + '</span>' +
            '<span class="small mut">' + price + '</span></button></li>';
        }).join('') + '</ul>';
      }

      listingsHtml += '<h3 style="margin:1rem 0 .4rem">Reviews</h3>';
      if (profile.reviews.length === 0) {
        listingsHtml += '<p class="small mut">No reviews yet.</p>';
      } else {
        listingsHtml += profile.reviews.map(function (review) {
          return '<p class="small" style="margin:.35rem 0">' + '★'.repeat(review.rating) +
            (review.comment ? ' “' + escapeHtml(review.comment) + '”' : '') +
            ' – ' + userLinkHtml(review.reviewer_id, review.reviewer_name) +
            ' <span class="mut">on ' + escapeHtml(review.item_title) + '</span></p>';
        }).join('');
      }
    }

    openModal('<div>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:.75rem">' +
      '<div style="display:flex;align-items:center;gap:.85rem">' +
      '<div class="avatar" style="width:64px;height:64px;font-size:1.35rem;flex-shrink:0;overflow:hidden;padding:0">' + avatarVisualHtml(person) + '</div>' +
      '<h2 style="margin:0">' + escapeHtml(profile.full_name) + '</h2>' +
      '</div>' +
      statusBadge(profile.status) +
      '</div>' +
      stats + listingsHtml +
      '<div class="actions">' + CANCEL_BUTTON.replace('Cancel', 'Close') + '</div>' +
      '</div>');
  },
  openProfile: function () {
    const user = currentUser();
    if (!user) {
      return;
    }
    const rawHandle = String(user.handle || '');
    let currentPlatform = 'Messenger';
    let currentHandleVal = rawHandle === '—' ? '' : rawHandle;
    if (rawHandle.includes(':')) {
      const parts = rawHandle.split(':');
      const p = parts[0].trim();
      if (['Messenger', 'Instagram', 'Telegram'].includes(p)) {
        currentPlatform = p;
        currentHandleVal = parts.slice(1).join(':').trim();
      }
    }
    const myItems = state.items.filter(function (it) { return it.ownerId === user.id; });
    const ratedItems = myItems.filter(function (it) { return it.ownerRating !== null && it.ownerRating !== undefined; });
    const ratingSummary = ratedItems.length > 0 ? ownerRatingText(ratedItems[0].ownerRating) : 'No reviews yet';

    const avatarSection =
      '<form id="form-avatar" style="margin-top:1rem;padding-top:1rem;border-top:1px solid rgba(0,0,0,.08)">' +
      '<h3 style="margin-bottom:.5rem">Profile picture</h3>' +
      '<div style="display:flex;align-items:center;gap:1rem;flex-wrap:wrap">' +
      '<div id="avatar-preview" class="avatar" style="width:64px;height:64px;font-size:1.35rem;flex-shrink:0;overflow:hidden;padding:0">' +
      avatarVisualHtml(user) +
      '</div>' +
      '<div style="flex:1;min-width:200px">' +
      '<label style="margin:0">Choose image (JPG, PNG, WEBP, GIF · max 5 MB)' +
      '<input type="file" name="avatar" accept="image/jpeg,image/png,image/webp,image/gif" required>' +
      '</label>' +
      '</div>' +
      '</div>' +
      '<div class="actions" style="margin-top:.65rem">' +
      '<button class="btn" type="submit">Save picture</button>' +
      (user.avatarUrl ? '<button class="btn ghost" type="button" data-act="removeAvatar">Remove picture</button>' : '') +
      '</div>' +
      '</form>';

    const handleSection = isAdmin(user) ? '' : (
      '<form id="form-profile" style="margin-top:1rem;padding-top:1rem;border-top:1px solid rgba(0,0,0,.08)">' +
      '<h3 style="margin-bottom:.4rem">Update chat handle</h3>' +
      '<div class="grid2">' +
      '<label>Platform<select name="platform">' +
      ['Messenger', 'Instagram', 'Telegram'].map(function (pl) {
        return '<option ' + (currentPlatform === pl ? 'selected' : '') + '>' + pl + '</option>';
      }).join('') +
      '</select></label>' +
      '<label>Handle / link<input name="handle" maxlength="120" required value="' + escapeHtml(currentHandleVal) + '" placeholder="m.me/yourname"></label>' +
      '</div>' +
      '<div class="actions"><button class="btn" type="submit">Save handle</button>' + CANCEL_BUTTON.replace('Cancel', 'Close') + '</div>' +
      '</form>'
    );

    openModal('<div>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:.75rem">' +
      '<div style="display:flex;align-items:center;gap:.85rem">' +
      '<div class="avatar" style="width:48px;height:48px;font-size:1.1rem;flex-shrink:0;overflow:hidden;padding:0">' + avatarVisualHtml(user) + '</div>' +
      '<div><h2 style="margin:0">' + escapeHtml(user.fullName) + '</h2>' +
      '<p class="small mut" style="margin:.15rem 0 0">' + escapeHtml(user.email) + '</p></div>' +
      '</div>' +
      statusBadge(user.status) +
      '</div>' +
      '<dl class="money" style="margin-top:.8rem">' +
      '<div><dt>Student / Staff ID</dt><dd>' + escapeHtml(user.studentId) + '</dd></div>' +
      '<div><dt>Campus</dt><dd>' + escapeHtml(user.campus) + '</dd></div>' +
      '<div><dt>Role</dt><dd>' + escapeHtml(capitalize(user.role)) + '</dd></div>' +
      (!isAdmin(user) ? '<div><dt>Owner rating</dt><dd>' + escapeHtml(ratingSummary) + '</dd></div>' : '') +
      '</dl>' +
      avatarSection +
      handleSection +
      (isAdmin(user) ? '<div class="actions">' + CANCEL_BUTTON.replace('Cancel', 'Close') + '</div>' : '') +
      '</div>');
  },
  openEditForm: function (data) {
    const item = findById(state.items, Number(data.id));
    if (!item) {
      return;
    }
    const mode = (item.allowHourly && item.pricePerDay > 0) ? 'both' : (item.allowHourly ? 'hourly' : 'daily');
    const showDay = (mode === 'daily' || mode === 'both');
    const showHour = (mode === 'hourly' || mode === 'both');
    // With approved bookings, the money terms renters agreed to stay fixed
    const locked = data.locked === '1';
    const lockAttr = locked ? ' readonly title="Locked while this item has bookings"' : '';
    const modeLabels = { daily: 'Daily only', hourly: 'Hourly only', both: 'Both daily and hourly' };
    const modeField = locked
      ? '<input type="hidden" name="rentMode" value="' + mode + '"><p class="small mut">Rental mode: ' + modeLabels[mode] + '</p>'
      : '<label>Rental mode<select name="rentMode">' +
      '<option value="daily" ' + (mode === 'daily' ? 'selected' : '') + '>Daily only</option>' +
      '<option value="hourly" ' + (mode === 'hourly' ? 'selected' : '') + '>Hourly only</option>' +
      '<option value="both" ' + (mode === 'both' ? 'selected' : '') + '>Both daily and hourly</option>' +
      '</select></label>';
    openModal('<form id="form-edit-item" data-id="' + item.id + '"><h2>Edit listing</h2>' +
      (locked ? '<p class="alert small">This item has approved bookings, so its prices, deposit and replacement value are locked until they finish. You can still edit everything else.</p>' : '') +
      '<div class="grid2"><label>Title<input name="title" required maxlength="60" value="' + escapeHtml(item.title) + '"></label>' +
      '<label>Tags / Keywords (optional)<input name="tags" maxlength="120" value="' + escapeHtml(item.tags || '') + '" placeholder="e.g. calculator, tripod, lab"></label></div>' +
      '<label>Description<textarea name="description" rows="2" required>' + escapeHtml(item.description) + '</textarea></label>' +
      '<label>Condition notes<input name="conditionNotes" required value="' + escapeHtml(item.conditionNotes) + '"></label>' +
      '<label>Replace photo (optional, leave blank to keep current)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp,image/gif"></label>' +
      modeField +
      '<div class="grid2">' +
      '<label id="wrap-price-day" style="' + (showDay ? '' : 'display:none') + '">Price per day (₱)<input type="number" name="pricePerDay" min="1" value="' + (item.pricePerDay || '') + '" ' + (showDay ? 'required' : '') + lockAttr + '></label>' +
      '<label id="wrap-price-hour" style="' + (showHour ? '' : 'display:none') + '">Price per hour (₱)<input type="number" name="pricePerHour" min="1" value="' + (item.pricePerHour || '') + '" ' + (showHour ? 'required' : '') + lockAttr + '></label>' +
      '<label>Deposit (₱)<input type="number" name="depositAmount" min="0" value="' + item.depositAmount + '" required' + lockAttr + '></label>' +
      '<label>Replacement value (₱)<input type="number" name="replacementValue" min="1" value="' + item.replacementValue + '" required' + lockAttr + '></label>' +
      '</div>' +
      '<div class="actions"><button class="btn" type="submit">Save changes</button>' + CANCEL_BUTTON + '</div></form>');
  },

  /* ----- Owner: post a new item ----- */
  openPostForm: function () {
    if (currentUser().status !== 'verified') {
      showToast('Only verified students can list items.', 'bad');
      return;
    }
    const catOptions = (CATEGORIES.length ? CATEGORIES : ['General']).map(function (cat) {
      return '<option value="' + escapeHtml(cat) + '">' + escapeHtml(cat) + '</option>';
    }).join('');
    openModal('<form id="form-item"><h2>Post an item</h2>' +
      '<div class="grid2"><label>Title<input name="title" required maxlength="60"></label>' +
      '<label>Category<select name="category">' + catOptions + '</select></label></div>' +
      '<label>Tags / Keywords (optional)<input name="tags" maxlength="120" placeholder="e.g. calculator, tripod, lab, book"></label>' +
      '<label>Description<textarea name="description" rows="2" required></textarea></label>' +
      '<label>Condition notes<input name="conditionNotes" required placeholder="e.g. slight scratch on the cover"></label>' +
      '<label>Item photo (optional, JPG/PNG/WEBP up to 5 MB)<input type="file" name="photo" accept="image/jpeg,image/png,image/webp,image/gif"></label>' +
      '<label>Rental mode<select name="rentMode">' +
      '<option value="daily">Daily only</option>' +
      '<option value="hourly">Hourly only</option>' +
      '<option value="both">Both daily and hourly</option>' +
      '</select></label>' +
      '<div class="grid2">' +
      '<label id="wrap-price-day">Price per day (₱)<input type="number" name="pricePerDay" min="1" required></label>' +
      '<label id="wrap-price-hour" style="display:none">Price per hour (₱)<input type="number" name="pricePerHour" min="1"></label>' +
      '<label>Deposit (₱)<input type="number" name="depositAmount" min="0" required></label>' +
      '<label>Replacement value (₱)<input type="number" name="replacementValue" min="1" required></label>' +
      '</div>' +
      '<div class="actions"><button class="btn" type="submit">Publish listing</button>' + CANCEL_BUTTON + '</div></form>');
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
      showToast(currentUser().status === 'declined'
        ? 'Your account verification was declined. Contact an admin from the About us page.'
        : 'Your account is pending verification by staff.', 'bad');
      return;
    }
    const today = nowForDatetimeInput().slice(0, 10);
    const hasDaily = item.pricePerDay > 0;
    const hasHourly = item.allowHourly;
    const defaultUnit = hasDaily ? 'day' : 'hour';

    let unitPicker = '';
    if (hasDaily && hasHourly) {
      unitPicker = '<label>Rental type<select name="billingUnit">' +
        '<option value="day">By the day (' + formatPeso(item.pricePerDay) + '/day)</option>' +
        '<option value="hour">By the hour (' + formatPeso(item.pricePerHour) + '/hr)</option>' +
        '</select></label>';
    } else {
      unitPicker = '<input type="hidden" name="billingUnit" value="' + defaultUnit + '">';
    }

    const hourOptions = Array.from({ length: 24 }, function (_, h) {
      const hh = String(h).padStart(2, '0') + ':00';
      const label = (h === 0 ? '12:00 AM' : h < 12 ? h + ':00 AM' : h === 12 ? '12:00 PM' : (h - 12) + ':00 PM');
      return '<option value="' + hh + '">' + label + '</option>';
    }).join('');

    const rateHeadline = [
      hasDaily ? formatPeso(item.pricePerDay) + '/day' : '',
      hasHourly ? formatPeso(item.pricePerHour) + '/hr' : ''
    ].filter(Boolean).join(' · ');

    openModal('<form id="form-request" data-id="' + item.id + '">' +
      '<h2>Request: ' + escapeHtml(item.title) + '</h2>' +
      '<p class="mut">' + rateHeadline + ' · deposit ' + formatPeso(item.depositAmount) + '</p>' +
      bookedSlotsHtml(item) +
      unitPicker +
      '<div id="req-daily-fields" style="' + (defaultUnit === 'day' ? '' : 'display:none') + '">' +
      '<div class="grid2"><label>Start date<input type="date" name="startDate" min="' + today + '" ' + (defaultUnit === 'day' ? 'required' : '') + '></label>' +
      '<label>End date<input type="date" name="endDate" min="' + today + '" ' + (defaultUnit === 'day' ? 'required' : '') + '></label></div>' +
      '</div>' +
      '<div id="req-hourly-fields" style="' + (defaultUnit === 'hour' ? '' : 'display:none') + '">' +
      '<label>Rental date<input type="date" name="hourDate" min="' + today + '" ' + (defaultUnit === 'hour' ? 'required' : '') + '></label>' +
      '<div class="grid2"><label>Start time<select name="startHour">' + hourOptions + '</select></label>' +
      '<label>End time<select name="endHour">' + hourOptions + '</select></label></div>' +
      '</div>' +
      '<p id="estimate" class="alert">Select schedule to see the total.</p>' +
      '<label class="chk"><input type="checkbox" name="acceptTerms" required> I accept the Terms of Service ' +
      escapeHtml(TERMS.version) + ' for this rental.</label>' +
      '<div class="actions"><button class="btn" type="submit">Send request</button>' + CANCEL_BUTTON + '</div></form>');
  },

  /* ----- Owner: remove a listing ----- */
  removeListing: function (data) {
    const item = findById(state.items, Number(data.id));
    if (!item) {
      return;
    }
    if (!window.confirm('Remove "' + item.title + '" from IskoRENT? Any pending requests on it will be cancelled.')) {
      return;
    }
    perform(async function () {
      await api('catalog.php?action=remove_item', { method: 'POST', body: { itemId: item.id } });
      return 'Listing removed.';
    });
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
    const rental = findById(state.rentals, Number(data.id));
    if (rental && rental.status === 'approved' &&
      !window.confirm('Cancel this approved rental? The dates are freed for other students. Nothing has been paid yet.')) {
      return;
    }
    perform(async function () {
      await api('rentals.php?action=cancel', { method: 'POST', body: { rentalId: Number(data.id) } });
      return rental && rental.status === 'approved' ? 'Rental cancelled.' : 'Request cancelled.';
    });
  },

  /* ----- Meetup: propose, counter-propose, or agree ----- */
  openScheduleForm: function (data) {
    openModal('<form id="form-schedule" data-id="' + data.id + '"><h2>Propose handover</h2>' +
      '<label>Approved campus spot<select name="locationId">' + spotOptionsHtml() + '</select></label>' +
      '<label>Date and time<input type="datetime-local" name="scheduledAt" required></label>' +
      '<div class="actions"><button class="btn" type="submit">Propose</button>' + CANCEL_BUTTON + '</div></form>');
  },
  openCounterScheduleForm: function (data) {
    const rental = findById(state.rentals, Number(data.id));
    const currentMeetup = rental ? rental.meetups.find(function (m) { return m.stage === 'handover'; }) : null;
    const currentInfo = currentMeetup
      ? '<p class="small mut">Current proposal: <strong>' + escapeHtml(currentMeetup.spotName) + '</strong> · ' + formatDate(currentMeetup.scheduledAt) + '</p>'
      : '';
    openModal('<form id="form-schedule" data-id="' + data.id + '" data-counter="1"><h2>Counter-propose handover</h2>' +
      currentInfo +
      '<label>New approved campus spot<select name="locationId">' + spotOptionsHtml() + '</select></label>' +
      '<label>New date and time<input type="datetime-local" name="scheduledAt" required></label>' +
      '<div class="actions"><button class="btn" type="submit">Send counter-proposal</button>' + CANCEL_BUTTON + '</div></form>');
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
  setVerification: function (data) {
    const user = findById(state.users, Number(data.id));
    const newStatus = data.status;
    if (newStatus === 'declined' &&
      !window.confirm('Decline ' + user.fullName + '? They can still browse, but cannot rent or post items unless you approve them later.')) {
      return;
    }
    perform(async function () {
      await api('admin.php?action=set_verification', { method: 'POST', body: { userId: user.id, status: newStatus } });
      return user.fullName + ' is now ' + newStatus + '.';
    });
  },
  deleteUser: function (data) {
    const user = findById(state.users, Number(data.id));
    if (!window.confirm('Remove ' + user.fullName + '’s account for good? Their email and student ID become free to sign up again. This cannot be undone.')) {
      return;
    }
    perform(async function () {
      await api('admin.php?action=delete_user', { method: 'POST', body: { userId: user.id } });
      return user.fullName + '’s account was removed.';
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
    const unit = values.billingUnit || 'day';
    let startAt, endAt;
    if (unit === 'hour') {
      if (!values.hourDate) {
        return rejectForm('Choose a rental date.');
      }
      if (values.endHour <= values.startHour) {
        return rejectForm('End time must be after start time.');
      }
      startAt = values.hourDate + ' ' + values.startHour + ':00';
      endAt = values.hourDate + ' ' + values.endHour + ':00';
    } else {
      if (values.endDate < values.startDate) {
        return rejectForm('End date must be on or after the start date.');
      }
      startAt = values.startDate;
      endAt = values.endDate;
    }
    await api('rentals.php?action=request', {
      method: 'POST', body: {
        itemId: Number(form.dataset.id), billingUnit: unit, startAt: startAt, endAt: endAt, acceptTerms: true
      }
    });
    state.tab = 'rentals';
    return 'Request sent. The owner will review it.';
  },

  // Sign in with school email and password
  'form-signin': async function (form, values) {
    let answer;
    try {
      answer = await api('auth.php?action=signin', {
        method: 'POST', body: {
          email: values.email.trim(), password: values.password
        }
      });
    } catch (error) {
      if (error.data && error.data.needsVerification) {       // right password, but the PUP email was never confirmed
        state.verifyEmail = error.data.email;
        state.tab = 'verify';
        return error.message;
      }
      throw error;
    }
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
    await api('auth.php?action=signup', {
      method: 'POST', body: {
        fullName: values.fullName.trim(), email: values.email.trim(), studentId: values.studentId.trim(),
        campus: values.campus, platform: values.platform, handle: values.handle.trim(),
        password: values.password, acceptTerms: true
      }
    });
    state.verifyEmail = values.email.trim().toLowerCase();
    state.tab = 'verify';
    return 'Almost there! We sent a 6-digit code to your PUP email.';
  },

  // The 6-digit code from the email: proves the student owns this PUP mailbox, then signs in
  'form-verify': async function (form, values) {
    const answer = await api('auth.php?action=verify_email', {
      method: 'POST', body: { email: state.verifyEmail, code: values.code }
    });
    state.verifyEmail = '';
    state.tab = tabsForUser(adaptUser(answer.user))[0];
    return 'Email verified. Welcome, ' + answer.user.full_name + '. An admin will now check your account.';
  },

  // Owner posts a new item
  'form-item': async function (form, values) {
    if (currentUser().status !== 'verified') {
      return rejectForm('Only verified students can list items.');
    }
    if (Number(values.replacementValue) < Number(values.depositAmount)) {
      return rejectForm('Replacement value must be at least the deposit.');
    }
    const mode = values.rentMode || 'daily';
    const allowHourly = (mode === 'hourly' || mode === 'both');
    const pricePerDay = (mode === 'hourly') ? 0 : Number(values.pricePerDay);
    const pricePerHour = allowHourly ? Number(values.pricePerHour) : null;

    const upload = new FormData();
    upload.append('title', values.title.trim());
    upload.append('category', (values.category || 'General').trim());
    if (values.tags && values.tags.trim()) {
      upload.append('tags', values.tags.trim());
    }
    upload.append('description', values.description.trim());
    upload.append('conditionNotes', values.conditionNotes.trim());
    upload.append('pricePerDay', String(pricePerDay));
    upload.append('allowHourly', allowHourly ? '1' : '0');
    if (allowHourly) {
      upload.append('pricePerHour', String(pricePerHour));
    }
    upload.append('depositAmount', String(Number(values.depositAmount)));
    upload.append('replacementValue', String(Number(values.replacementValue)));
    if (form.elements.photo && form.elements.photo.files.length > 0) {
      upload.append('photo', form.elements.photo.files[0]);
    }

    await api('catalog.php?action=create_item', { method: 'POST', formData: upload });
    state.tab = 'listings';
    return 'Listing published. It now appears on Home.';
  },

  // Owner edits an existing listing
  'form-edit-item': async function (form, values) {
    if (Number(values.replacementValue) < Number(values.depositAmount)) {
      return rejectForm('Replacement value must be at least the deposit.');
    }
    const mode = values.rentMode || 'daily';
    const allowHourly = (mode === 'hourly' || mode === 'both');
    const pricePerDay = (mode === 'hourly') ? 0 : Number(values.pricePerDay);
    const pricePerHour = allowHourly ? Number(values.pricePerHour) : null;

    const upload = new FormData();
    upload.append('itemId', form.dataset.id);
    upload.append('title', values.title.trim());
    if (values.tags && values.tags.trim()) {
      upload.append('tags', values.tags.trim());
    }
    upload.append('description', values.description.trim());
    upload.append('conditionNotes', values.conditionNotes.trim());
    upload.append('pricePerDay', String(pricePerDay));
    upload.append('allowHourly', allowHourly ? '1' : '0');
    if (allowHourly) {
      upload.append('pricePerHour', String(pricePerHour));
    }
    upload.append('depositAmount', String(Number(values.depositAmount)));
    upload.append('replacementValue', String(Number(values.replacementValue)));
    if (form.elements.photo && form.elements.photo.files.length > 0) {
      upload.append('photo', form.elements.photo.files[0]);
    }

    await api('catalog.php?action=update_item', { method: 'POST', formData: upload });
    return 'Listing updated.';
  },

  // User uploads or changes their profile picture
  'form-avatar': async function (form) {
    if (!form.elements.avatar || !form.elements.avatar.files.length) {
      return rejectForm('Choose an image file first.');
    }
    const file = form.elements.avatar.files[0];
    if (file.size > 5 * 1024 * 1024) {
      return rejectForm('Profile picture must be 5 MB or smaller.');
    }
    const upload = new FormData();
    upload.append('avatar', file);
    await api('profile.php?action=update_avatar', { method: 'POST', formData: upload });
    return 'Profile picture updated.';
  },

  // Student updates their social chat handle
  'form-profile': async function (form, values) {
    await api('profile.php?action=update_handle', {
      method: 'POST', body: {
        platform: values.platform, handle: values.handle.trim()
      }
    });
    return 'Chat handle updated.';
  },

  // Admin adds a new approved meetup spot
  'form-add-spot': async function (form, values) {
    await api('profile.php?action=add_spot', {
      method: 'POST', body: {
        spotName: values.spotName.trim(), campus: values.campus.trim()
      }
    });
    return 'Approved meetup spot added.';
  },

  // Propose or counter-propose a handover meetup at an approved spot
  'form-schedule': async function (form, values) {
    await api('meetups.php?action=propose', {
      method: 'POST', body: {
        rentalId: Number(form.dataset.id), locationId: Number(values.locationId), scheduledAt: values.scheduledAt
      }
    });
    return form.dataset.counter === '1'
      ? 'Counter-proposal sent. Waiting for the other student to agree.'
      : 'Handover proposed. Waiting for the other student.';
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
    const answer = await api('disputes.php?action=file', {
      method: 'POST', body: {
        rentalId: Number(form.dataset.id), reason: values.reason, details: values.details.trim(),
        claim: Math.max(0, Number(values.claim) || 0)
      }
    });
    if (answer.claim_capped) {
      return 'Claim capped at the replacement value (' + formatPeso(answer.replacement_value) + ').';
    }
    return 'Dispute filed. Staff will review the evidence.';
  },

  // Admin resolves a dispute (award is capped at the replacement value)
  'form-resolve': async function (form, values) {
    const answer = await api('disputes.php?action=resolve', {
      method: 'POST', body: {
        disputeId: Number(form.dataset.id), award: Math.max(0, Number(values.award) || 0), notes: values.notes.trim()
      }
    });
    return 'Resolved. Compensation ' + formatPeso(answer.award) + ' (capped at ' + formatPeso(answer.replacement_value) + ').';
  },

  // Star rating + comment about the other student
  'form-review': async function (form, values) {
    await api('reviews.php', {
      method: 'POST', body: {
        rentalId: Number(form.dataset.id), rating: Number(values.rating), comment: values.comment.trim()
      }
    });
    return 'Review submitted. Thank you!';
  },

  // Contact support email draft (works for both guests and signed-in users)
  'form-support': async function (form, values) {
    const draft = buildSupportDraft(values);
    window.location.href = 'mailto:' + SUPPORT_EMAIL +
      '?subject=' + encodeURIComponent(draft.subject) +
      '&body=' + encodeURIComponent(draft.body);
    return 'Opening your email app with the report draft…';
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
    if (button.dataset.act === 'openUserProfile') {
      event.preventDefault();          // a name inside a rental summary should not fold the card
    }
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
  const publicForms = ['form-signin', 'form-signup', 'form-verify', 'form-support'];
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

// Item cards are keyboard friendly: Enter or Space opens the details
document.addEventListener('keydown', function (event) {
  const card = event.target.closest && event.target.closest('.pcard');
  if (card && event.target === card && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    ACTIONS.openItemDetails(card.dataset);
  }
});

// Live preview when choosing a new profile picture
document.addEventListener('change', function (event) {
  const form = event.target.form;
  if (form && form.id === 'form-avatar' && event.target.name === 'avatar') {
    const file = event.target.files && event.target.files[0];
    const preview = document.getElementById('avatar-preview');
    if (file && preview) {
      const reader = new FileReader();
      reader.onload = function (e) {
        preview.innerHTML = '<img src="' + e.target.result + '" alt="Preview" style="width:100%;height:100%;object-fit:cover;border-radius:50%;display:block">';
      };
      reader.readAsDataURL(file);
    }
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
      rateType: form.elements.rateType.value,
      campus: form.elements.campus.value,
      maxPrice: form.elements.maxPrice.value,
      availability: form.elements.availability.value,
      freeOn: form.elements.freeOn.value,
      sort: form.elements.sort.value
    };
    $('#grid').innerHTML = buildCatalogCards();
    const clearBtn = document.getElementById('clear-filters-btn');
    if (clearBtn) {
      const hasAny = Boolean(state.filters.search || state.filters.rateType || state.filters.campus || state.filters.maxPrice || state.filters.availability || state.filters.freeOn || state.filters.sort !== 'recent');
      clearBtn.style.display = hasAny ? '' : 'none';
    }
  }

  if (form.id === 'form-item' || form.id === 'form-edit-item') {
    const mode = form.elements.rentMode.value;
    const dayWrap = document.getElementById('wrap-price-day');
    const hourWrap = document.getElementById('wrap-price-hour');
    const showDay = (mode === 'daily' || mode === 'both');
    const showHour = (mode === 'hourly' || mode === 'both');
    dayWrap.style.display = showDay ? '' : 'none';
    hourWrap.style.display = showHour ? '' : 'none';
    form.elements.pricePerDay.required = showDay;
    form.elements.pricePerHour.required = showHour;
  }

  if (form.id === 'form-request') {
    const item = findById(state.items, Number(form.dataset.id));
    const unit = form.elements.billingUnit.value;
    const dailyBox = document.getElementById('req-daily-fields');
    const hourlyBox = document.getElementById('req-hourly-fields');
    dailyBox.style.display = unit === 'day' ? '' : 'none';
    hourlyBox.style.display = unit === 'hour' ? '' : 'none';
    form.elements.startDate.required = (unit === 'day');
    form.elements.endDate.required = (unit === 'day');
    form.elements.hourDate.required = (unit === 'hour');

    if (unit === 'hour') {
      const hDate = form.elements.hourDate.value;
      const sHour = Number(form.elements.startHour.value.slice(0, 2));
      const eHour = Number(form.elements.endHour.value.slice(0, 2));
      if (hDate && eHour > sHour) {
        const hours = eHour - sHour;
        $('#estimate').textContent = hours + ' hour(s) × ' + formatPeso(item.pricePerHour) + ' = ' +
          formatPeso(hours * item.pricePerHour) + ' fee + ' + formatPeso(item.depositAmount) + ' refundable deposit';
      } else {
        $('#estimate').textContent = 'Select a date and valid end time after start time.';
      }
    } else {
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
  }
});

// Builds live activity notifications from the student's rentals & incoming requests
function buildNotificationItems() {
  const notes = [];
  state.rentals.forEach(function (rental) {
    const can = rental.can || {};
    const tab = rental.myRole === 'owner' ? 'listings' : 'rentals';
    const otherName = rental.myRole === 'renter' ? rental.ownerName : rental.renterName;

    if (can.approve) {
      notes.push({
        urgent: true, tab: tab, title: 'New rental request: ' + rental.itemTitle,
        detail: rental.renterName + ' wants to rent this item. Review and approve or decline.'
      });
    } else if (can.agree_meetup) {
      notes.push({
        urgent: true, tab: tab, title: 'Meetup proposed: ' + rental.itemTitle,
        detail: otherName + ' proposed a campus handover spot and time.'
      });
    } else if (can.pay) {
      notes.push({
        urgent: true, tab: tab, title: 'Payment needed: ' + rental.itemTitle,
        detail: 'Meetup agreed. Pay the rental fee and refundable deposit to proceed.'
      });
    } else if (can.log_handover) {
      notes.push({
        urgent: true, tab: tab, title: 'Ready for handover: ' + rental.itemTitle,
        detail: 'Upload a confirmation photo and condition report at the meetup.'
      });
    } else if (can.log_return && rental.myRole === 'owner') {
      notes.push({
        urgent: true, tab: tab, title: 'Awaiting item return: ' + rental.itemTitle,
        detail: 'Inspect and log the return with a photo and condition report once returned.'
      });
    } else if (can.settle) {
      notes.push({
        urgent: true, tab: tab, title: 'Item returned: ' + rental.itemTitle,
        detail: 'Settle the rental to refund ' + rental.renterName + '’s deposit.'
      });
    } else if (can.review) {
      notes.push({
        urgent: true, tab: tab, title: 'Leave a review: ' + rental.itemTitle,
        detail: 'Rental closed. Rate your experience with ' + otherName + '.'
      });
    } else if (rental.otherHandle && !['closed', 'rejected', 'cancelled'].includes(rental.status)) {
      notes.push({
        urgent: false, tab: tab, title: 'Chat unlocked: ' + rental.itemTitle,
        detail: otherName + ' (' + rental.otherHandle + ') · Status: ' + String(rental.status).replace(/_/g, ' ')
      });
    }
  });
  return notes;
}

// The IskoRENT logo on a white badge (the navy wordmark needs a light background)
function logoHtml(extraClass) {
  return '<img class="logo ' + (extraClass || '') + '" src="images/logo.png" alt="IskoRENT" width="1112" height="207">';
}
function brandButton(user) {
  const homeTab = isAdmin(user) ? 'users' : 'browse';
  return '<button type="button" class="brand" data-act="navigate" data-tab="' + homeTab + '" aria-label="IskoRENT home">' +
    logoHtml() + '</button>';
}

// The top bar, as designed: guests, students and staff each get their own set of links
function buildTopBar(user, allowedTabs) {
  function link(tab) {
    return '<button type="button" class="navlink" data-act="navigate" data-tab="' + tab + '" ' +
      (tab === state.tab ? 'aria-current="page"' : '') + '>' + TAB_LABELS[tab] + '</button>';
  }

  if (!user) {
    return '<div class="nav-left">' + brandButton(user) + link('browse') + link('howitworks') + '</div>' +
      '<div class="nav-right">' + link('signin') +
      '<button type="button" class="pill-gold" data-act="navigate" data-tab="signup" ' +
      (state.tab === 'signup' ? 'aria-current="page"' : '') + '>Sign Up</button></div>';
  }
  if (isAdmin(user)) {
    return '<div class="nav-left">' + brandButton(user) + link('users') + link('spots') + link('disputes') + link('howitworks') + '</div>' +
      '<div class="nav-right"><button type="button" class="avatar" style="border:0;cursor:pointer;overflow:hidden;padding:0" data-act="openProfile" title="View profile: ' + escapeHtml(user.fullName) + '">' + avatarVisualHtml(user) + '</button>' +
      '<span class="vline"></span><button type="button" class="navlink" data-act="logout">Log out</button></div>';
  }
  return '<div class="nav-left"><button type="button" class="iconbtn" data-act="openMenu" aria-label="Menu">' + ICONS.menu + '</button>' +
    brandButton(user) +
    link('browse') + link('howitworks') + '</div>' +
    '<div class="nav-right">' +
    (function () {
      const urgentCount = buildNotificationItems().filter(function (n) { return n.urgent; }).length;
      const badge = urgentCount > 0 ? '<span class="badge-count">' + urgentCount + '</span>' : '';
      return '<button type="button" class="iconbtn gold notifbtn" data-act="openNotifications" aria-label="Notifications">' + ICONS.bell + badge + '</button>';
    })() +
    '<button type="button" class="btn-post" data-act="openPostForm">' + ICONS.plus + '<span class="lbl">Post an item</span></button>' +
    link('rentals') +
    '<button type="button" class="navlink" data-act="navigate" data-tab="listings" ' + (state.tab === 'listings' ? 'aria-current="page"' : '') + '>' +
    ICONS.cart + '<span class="hide-sm">Your items</span></button>' +
    '<button type="button" class="avatar" style="border:0;cursor:pointer;overflow:hidden;padding:0" data-act="openProfile" title="View profile: ' + escapeHtml(user.fullName) + '">' + avatarVisualHtml(user) + '</button>' +
    '<span class="vline"></span><button type="button" class="navlink" data-act="logout">Log out</button></div>';
}

function buildFooter(user) {
  const marketplaceLinks = user
    ? [['browse', 'Home'], ['howitworks', 'How it works'], ['listings', 'Your items']]
    : [['browse', 'Home'], ['howitworks', 'How it works'], ['signup', 'Sign up']];
  function item(tab, label) {
    return '<li><button type="button" data-act="navigate" data-tab="' + tab + '">' + label + '</button></li>';
  }
  const firstTab = isAdmin(user) ? 'users' : null;
  return '<div class="foot"><div><span class="logo-badge">' + logoHtml() + '</span>' +
    '<p class="about">IskoRENT connects verified PUP Manila students to rent and lend school essentials, with safe campus ' +
    'meetups, clear condition records, and fully refundable deposits.</p></div>' +
    '<div class="cols"><div><h4>Company</h4><ul>' + item('about', 'About us') + item('contact', 'Contact support') +
    '<li><button type="button" data-act="openTerms">Terms and services</button></li></ul></div>' +
    '<div><h4>Marketplace</h4><ul>' + (firstTab ? item(firstTab, 'Home') : marketplaceLinks.map(function (entry) { return item(entry[0], entry[1]); }).join('')) +
    '</ul></div></div>' +
    '<p class="copy">© 2026 IskoRENT Polytechnic University of the Philippines</p></div>';
}

// Redraws the whole page from `state`
function render() {
  const user = currentUser();
  const allowedTabs = tabsForUser(user);
  if (!allowedTabs.includes(state.tab)) {
    state.tab = allowedTabs[0];
  }

  $('#nav').innerHTML = buildTopBar(user, allowedTabs);

  // Reminder for accounts that are not verified yet
  let bannerHtml = '';
  if (user && user.status === 'pending' && !isAdmin(user)) {
    bannerHtml = '<p class="alert">Your account is pending verification. You can browse now. ' +
      'Renting and listing unlock once an admin approves you.</p>';
  } else if (user && user.status === 'declined' && !isAdmin(user)) {
    bannerHtml = '<p class="alert">Your account verification was declined, so you cannot rent or post items. ' +
      'Check that your school email and student ID are correct, then contact one of the admins on the ' +
      '<a href="#" data-act="navigate" data-tab="about">About us</a> page.</p>';
  }
  $('#banner').innerHTML = bannerHtml;

  $('#view').innerHTML = PAGES[state.tab]();
  $('#footer').innerHTML = buildFooter(user);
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
