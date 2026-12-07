const SUPABASE_URL = "https://cnkznpkvwoqxaiywwmhr.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_xlNQ_QudJNUlMLjWpr0iJA_YgO87tox";
// Same Supabase project, separate app/schema (packing_list). "Pack" links
// on each trip open that app straight into (or importing) this trip.
const PACKING_LIST_URL = "https://benselby2a.github.io/packinglist/";
// Same project, read-only direct REST access to the packing_list schema's
// item catalogue - same technique pack.js uses (Accept-Profile header, not a
// second supabase-js client), just for one table and GET only.
const PACKING_LIST_SCHEMA = "packing_list";
const PACKING_HOUSEHOLD_ID = "shared-household";
const PACKING_CATEGORY_ORDER = ["Clothes", "Footwear", "Toiletries", "Health", "Tech", "Documents", "Food And Drink", "Other"];
const HIDE_COMPLETED_STORAGE_KEY = "holidayPlanner.hideCompletedTrips";
const SELECTED_YEAR_STORAGE_KEY = "holidayPlanner.selectedYear";
const HEATMAP_FREE_STORAGE_KEY = "holidayPlanner.heatmapShowFree";
const HEATMAP_WORK_STORAGE_KEY = "holidayPlanner.heatmapShowWork";
let statusToastTimer = null;
const inHub = window !== window.parent;

let db = null;
if (window.supabase && SUPABASE_URL && SUPABASE_ANON_KEY) {
  db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    db: { schema: "holidaycalendar" },
  });
}

if (inHub) {
  document.documentElement.setAttribute("data-hub", "");
}

(function initThemeToggle() {
  const saved = localStorage.getItem("mhp-theme");
  if (saved) document.documentElement.setAttribute("data-theme", saved);
  const btn = document.getElementById("theme-toggle-btn");
  if (!btn) return;
  function updateIcon() {
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    btn.textContent = dark ? "☀️" : "🌙";
  }
  updateIcon();
  btn.addEventListener("click", function () {
    const current = document.documentElement.getAttribute("data-theme");
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("mhp-theme", next);
    updateIcon();
  });
  new MutationObserver(updateIcon).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
})();

function defaultPlannerYear() {
  return new Date().getFullYear();
}

function readSelectedYearPref() {
  try {
    const raw = window.localStorage.getItem(SELECTED_YEAR_STORAGE_KEY);
    if (raw === null || raw.trim() === "") return null;
    const year = Number(raw);
    return Number.isInteger(year) ? year : null;
  } catch (_) {
    return null;
  }
}

function writeSelectedYearPref(year) {
  try {
    window.localStorage.setItem(SELECTED_YEAR_STORAGE_KEY, String(year));
  } catch (_) {
    // Ignore localStorage access issues.
  }
}

function readHideCompletedPref() {
  try {
    return window.localStorage.getItem(HIDE_COMPLETED_STORAGE_KEY) === "1";
  } catch (_) {
    return false;
  }
}

function writeHideCompletedPref(value) {
  try {
    window.localStorage.setItem(HIDE_COMPLETED_STORAGE_KEY, value ? "1" : "0");
  } catch (_) {
    // Ignore localStorage access issues (private mode, browser policy, etc.)
  }
}

function readHeatmapFreePref() {
  try {
    return window.localStorage.getItem(HEATMAP_FREE_STORAGE_KEY) === "1";
  } catch (_) {
    return false;
  }
}

function writeHeatmapFreePref(value) {
  try {
    window.localStorage.setItem(HEATMAP_FREE_STORAGE_KEY, value ? "1" : "0");
  } catch (_) {
    // Ignore localStorage access issues.
  }
}

// Defaults to shown (missing key reads as not "0") - unlike the free-days
// toggle, which defaults to hidden - so work trips aren't invisible by
// default the first time this ships.
function readHeatmapWorkPref() {
  try {
    return window.localStorage.getItem(HEATMAP_WORK_STORAGE_KEY) !== "0";
  } catch (_) {
    return true;
  }
}

function writeHeatmapWorkPref(value) {
  try {
    window.localStorage.setItem(HEATMAP_WORK_STORAGE_KEY, value ? "1" : "0");
  } catch (_) {
    // Ignore localStorage access issues.
  }
}

const state = {
  people: [],
  peopleNames: [],
  holidays: [],
  bankHolidays: [],
  year: readSelectedYearPref() ?? defaultPlannerYear(),
  hideCompleted: readHideCompletedPref(),
  showHeatmapFree: readHeatmapFreePref(),
  showHeatmapWork: readHeatmapWorkPref(),
  view: "table",
  worldMapFeatures: null,
  worldMapNameIndex: null,
};

const HOLIDAY_STATUSES = ["planning", "booked", "happened"];
const BASE_YEAR = new Date().getFullYear();
const YEAR_MIN = 2012;
const YEAR_MAX = BASE_YEAR + 3;
const RECOGNIZED_COUNTRIES = [
  "Afghanistan","Albania","Algeria","Andorra","Angola","Antigua and Barbuda","Argentina","Armenia","Australia","Austria",
  "Azerbaijan","Bahamas","Bahrain","Bangladesh","Barbados","Belarus","Belgium","Belize","Benin","Bhutan","Bolivia",
  "Bosnia and Herzegovina","Botswana","Brazil","Brunei","Bulgaria","Burkina Faso","Burundi","Cabo Verde","Cambodia","Cameroon",
  "Canada","Central African Republic","Chad","Chile","China","Colombia","Comoros","Congo","Costa Rica","Cote d'Ivoire",
  "Croatia","Cuba","Cyprus","Czechia","Democratic Republic of the Congo","Denmark","Djibouti","Dominica","Dominican Republic",
  "Ecuador","Egypt","El Salvador","Equatorial Guinea","Eritrea","Estonia","Eswatini","Ethiopia","Fiji","Finland","France",
  "Gabon","Gambia","Georgia","Germany","Ghana","Greece","Grenada","Guatemala","Guernsey","Guinea","Guinea-Bissau","Guyana","Haiti",
  "Honduras","Hungary","Iceland","India","Indonesia","Iran","Iraq","Ireland","Israel","Italy","Jamaica","Japan","Jersey","Jordan",
  "Kazakhstan","Kenya","Kiribati","Kuwait","Kyrgyzstan","Laos","Latvia","Lebanon","Lesotho","Liberia","Libya","Liechtenstein",
  "Lithuania","Luxembourg","Madagascar","Malawi","Malaysia","Maldives","Mali","Malta","Marshall Islands","Mauritania",
  "Mauritius","Mexico","Micronesia","Moldova","Monaco","Mongolia","Montenegro","Morocco","Mozambique","Myanmar","Namibia",
  "Nauru","Nepal","Netherlands","New Zealand","Nicaragua","Niger","Nigeria","North Korea","North Macedonia","Norway","Oman",
  "Pakistan","Palau","Panama","Papua New Guinea","Paraguay","Peru","Philippines","Poland","Portugal","Qatar","Romania","Russia",
  "Rwanda","Saint Kitts and Nevis","Saint Lucia","Saint Vincent and the Grenadines","Samoa","San Marino","Sao Tome and Principe",
  "Saudi Arabia","Senegal","Serbia","Seychelles","Sierra Leone","Singapore","Slovakia","Slovenia","Solomon Islands","Somalia",
  "South Africa","South Korea","South Sudan","Spain","Sri Lanka","Sudan","Suriname","Sweden","Switzerland","Syria","Tajikistan",
  "Tanzania","Thailand","Timor-Leste","Togo","Tonga","Trinidad and Tobago","Tunisia","Turkey","Turkmenistan","Tuvalu","Uganda",
  "Ukraine","United Arab Emirates","United Kingdom","United States","Uruguay","Uzbekistan","Vanuatu","Vatican City","Venezuela",
  "Vietnam","Yemen","Zambia","Zimbabwe","Palestine"
];

const WORLD_MAP_URL = "./data/world-50m.json";
const WORLD_MAP_W = 960;
const WORLD_MAP_H = 500;
// Countries rendering smaller than this on the map (small island nations, city
// states) get a fallback marker dot placed at their center, since their actual
// polygon can be well under a pixel wide and otherwise invisible.
const MAP_TINY_COUNTRY_PX = 4;
const MAP_MARKER_RADIUS = 2.2;
// Countries above the tiny threshold but still small (many island nations) get
// their actual shape scaled up a little around its own center, so they read as
// more than a sliver without turning into an abstract dot.
const MAP_SMALL_COUNTRY_PX = 20;
const MAP_SMALL_EXAGGERATION = 1.6;
const MAP_ZOOM_MIN = 1;
const MAP_ZOOM_MAX = 8;

// Absent from the boundary dataset even at this resolution — Tuvalu's total land
// area (~26 km²) is below what gets included at 50m. Added as a marker-only
// "phantom" entry (no polygon) so it still gets a spot on the map.
const MAP_PHANTOM_COUNTRIES = [{ name: "Tuvalu", lon: 179.1, lat: -8.5 }];

// The boundary dataset draws sovereign-state territory as one feature, so some
// countries' overseas departments/territories (geographically on another
// continent entirely) are bundled into the same polygon as the mainland — e.g.
// "France" includes French Guiana, Martinique, Guadeloupe, Mayotte and Réunion.
// That makes a trip to mainland France light up South America/the Caribbean too,
// so drop those far-flung pieces by bounding box, keyed by the map's country name.
const MAP_TERRITORY_EXCLUSIONS = {
  France: [
    { lonMin: -56, lonMax: -50, latMin: 0, latMax: 7 },      // French Guiana
    { lonMin: -63, lonMax: -60, latMin: 14, latMax: 17 },    // Martinique & Guadeloupe
    { lonMin: 44, lonMax: 46, latMin: -14, latMax: -12 },    // Mayotte
    { lonMin: 54, lonMax: 57, latMin: -22, latMax: -20 },    // Réunion
  ],
  Netherlands: [
    { lonMin: -71, lonMax: -62, latMin: 11, latMax: 18.5 },  // Aruba, Curaçao, Bonaire, Sint Maarten, Saba, Sint Eustatius
  ],
};

// Country-name matching between RECOGNIZED_COUNTRIES and the boundary dataset's own
// naming (which favours abbreviations, e.g. "St. Kitts and Nevis", "Dem. Rep. Congo").
// Expand common abbreviations, then fuzzy-match on normalized token overlap so we don't
// need an exhaustive 1:1 lookup table for every country.
const MAP_NAME_ABBREVIATIONS = {
  st: "saint", rep: "republic", dem: "democratic", eq: "equatorial",
  herz: "herzegovina", gren: "grenadines", vin: "vincent", is: "islands",
  s: "south", barb: "barbuda",
};
const MAP_NAME_ALIASES = {
  "united states": "united states of america",
  "usa": "united states of america",
  "us": "united states of america",
  "uk": "united kingdom",
  "uae": "united arab emirates",
  "vatican city": "vatican",
  "north macedonia": "macedonia",
};

function normalizeMapCountryName(raw) {
  const stripped = String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/'/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const tokens = stripped
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => MAP_NAME_ABBREVIATIONS[t] || t)
    .filter((t) => t !== "the" && t !== "of");
  return tokens.join(" ");
}

function tokenSimilarity(a, b) {
  const ta = new Set(a.split(" ").filter(Boolean));
  const tb = new Set(b.split(" ").filter(Boolean));
  if (!ta.size || !tb.size) return 0;
  let common = 0;
  for (const t of ta) if (tb.has(t)) common += 1;
  return common / Math.max(ta.size, tb.size);
}

// Fuzzy-resolve a trip's country (or a RECOGNIZED_COUNTRIES entry) to a boundary-dataset
// feature name. mapNameIndex maps normalized map names -> their original display name.
function matchCountryToMapName(countryName, mapNameIndex) {
  const norm = normalizeMapCountryName(countryName);
  const alias = MAP_NAME_ALIASES[norm];
  if (alias) {
    const aliasHit = mapNameIndex.get(normalizeMapCountryName(alias));
    if (aliasHit) return aliasHit;
  }
  const exact = mapNameIndex.get(norm);
  if (exact) return exact;

  let best = null;
  let bestScore = 0;
  for (const [mapNorm, mapName] of mapNameIndex) {
    const score = tokenSimilarity(norm, mapNorm);
    if (score > bestScore) {
      bestScore = score;
      best = mapName;
    }
  }
  return bestScore >= 0.5 ? best : null;
}

const el = {
  pageLoadingOverlay: document.getElementById("page-loading-overlay"),
  peopleForm: document.getElementById("people-form"),
  peopleList: document.getElementById("people-list"),
  peopleModal: document.getElementById("people-modal"),
  peopleCancel: document.getElementById("people-cancel"),
  openPeople: document.getElementById("open-people"),
  packingCatalogModal: document.getElementById("packing-catalog-modal"),
  packingCatalogCancel: document.getElementById("packing-catalog-cancel"),
  openPackingCatalog: document.getElementById("open-packing-catalog"),
  packingCatalogList: document.getElementById("packing-catalog-list"),
  openAddHoliday: document.getElementById("open-add-holiday"),
  personForm: document.getElementById("person-form"),
  holidayForm: document.getElementById("holiday-form"),
  holidayAllowanceWarning: document.getElementById("holiday-allowance-warning"),
  peopleSummary: document.getElementById("people-summary"),
  allowanceYearLabel: document.getElementById("allowance-year-label"),
  allowancePerson: document.getElementById("allowance-person"),
  allowanceSummary: document.getElementById("allowance-summary"),
  addCountry: document.getElementById("add-country"),
  editCountry: document.getElementById("edit-country"),
  recognizedCountriesList: document.getElementById("recognized-countries-list"),
  addCountriesChips: document.getElementById("add-countries-chips"),
  addCountriesInput: document.getElementById("add-countries-input"),
  addCountriesAddBtn: document.getElementById("add-countries-add-btn"),
  editCountriesChips: document.getElementById("edit-countries-chips"),
  editCountriesInput: document.getElementById("edit-countries-input"),
  editCountriesAddBtn: document.getElementById("edit-countries-add-btn"),
  holidayHeatmap: document.getElementById("holiday-heatmap"),
  holidayBurndown: document.getElementById("holiday-burndown"),
  holidayTodos: document.getElementById("holiday-todos"),
  countryMap: document.getElementById("country-map"),
  nextBigHolidayHero: document.getElementById("next-big-holiday-hero"),
  openAllowance: document.getElementById("open-allowance"),
  allowanceModal: document.getElementById("allowance-modal"),
  allowanceCancel: document.getElementById("allowance-cancel"),
  addHolidayModal: document.getElementById("add-holiday-modal"),
  addHolidayCancel: document.getElementById("add-holiday-cancel"),
  holidayHeading: document.getElementById("holiday-heading"),
  holidayFormSubmit: document.getElementById("holiday-form-submit"),
  editModal: document.getElementById("edit-modal"),
  editHolidayForm: document.getElementById("edit-holiday-form"),
  removeHoliday: document.getElementById("remove-holiday"),
  editCancel: document.getElementById("edit-cancel"),
  peopleCheckboxes: document.getElementById("people-checkboxes"),
  editPeopleCheckboxes: document.getElementById("edit-people-checkboxes"),
  peopleLabelText: document.getElementById("people-label-text"),
  editPeopleLabelText: document.getElementById("edit-people-label-text"),
  holidayTable: document.getElementById("holiday-table"),
  tableTab: document.getElementById("table-tab"),
  calendarTab: document.getElementById("calendar-tab"),
  tableView: document.getElementById("table-view"),
  calendarView: document.getElementById("calendar-view"),
  hideCompleted: document.getElementById("hide-completed"),
  yearSelect: document.getElementById("year-select"),
  yearPrev: document.getElementById("year-prev"),
  yearNext: document.getElementById("year-next"),
  openBankHolidays: document.getElementById("open-bank-holidays"),
  bankHolidaysModal: document.getElementById("bank-holidays-modal"),
  bankHolidaysCancel: document.getElementById("bank-holidays-cancel"),
  bankHolidayForm: document.getElementById("bank-holiday-form"),
  bankHolidayList: document.getElementById("bank-holiday-list"),
  plannerYear: document.getElementById("planner-year"),
  calendarGrid: document.getElementById("calendar-grid"),
  monthTemplate: document.getElementById("month-template"),
};

function setStatusMessage(message, isError = false) {
  let node = document.getElementById("status-toast");
  if (!node) {
    node = document.createElement("div");
    node.id = "status-toast";
    node.className = "status-toast hidden";
    document.body.appendChild(node);
  }

  if (statusToastTimer) {
    clearTimeout(statusToastTimer);
    statusToastTimer = null;
  }

  node.classList.remove("hidden", "error", "success");
  node.classList.add(isError ? "error" : "success");
  node.textContent = message;
  statusToastTimer = window.setTimeout(() => {
    node.classList.add("hidden");
  }, isError ? 4500 : 3000);
}

// Counted rather than a plain boolean so overlapping loads (e.g. a rapid year
// change while the initial load is still in flight) don't hide the overlay early
// just because one of them finished.
let pageLoadingDepth = 0;
function showPageLoading() {
  pageLoadingDepth += 1;
  el.pageLoadingOverlay?.classList.remove("hidden");
}
function hidePageLoading() {
  pageLoadingDepth = Math.max(0, pageLoadingDepth - 1);
  if (pageLoadingDepth === 0) el.pageLoadingOverlay?.classList.add("hidden");
}

function populateCountrySelect(selectEl, selected = "United Kingdom") {
  if (!selectEl) return;
  selectEl.innerHTML = RECOGNIZED_COUNTRIES
    .map((country) => `<option value="${country}" ${country === selected ? "selected" : ""}>${country}</option>`)
    .join("");
}

// Only matches when the full country name appears as whole words in the
// location text (e.g. "Paris, France" matches France) - a plain substring
// check would also fire mid-word or on a half-typed name (e.g. "China"
// matching "Indianapolis" or matching while the user is still typing "Chin").
function inferCountryFromLocation(locationText) {
  const text = String(locationText || "").trim().toLowerCase();
  if (!text) return null;
  const words = text.split(/[^a-z]+/).filter(Boolean);
  for (const country of RECOGNIZED_COUNTRIES) {
    const countryWords = country.toLowerCase().split(/[^a-z]+/).filter(Boolean);
    for (let i = 0; i <= words.length - countryWords.length; i += 1) {
      if (countryWords.every((word, j) => words[i + j] === word)) return country;
    }
  }
  return null;
}

function populateRecognizedCountriesDatalist() {
  if (!el.recognizedCountriesList) return;
  el.recognizedCountriesList.innerHTML = RECOGNIZED_COUNTRIES.map((c) => `<option value="${c}"></option>`).join("");
}

// ── Additional countries on a trip ─────────────────────────────────────────
// The primary <select> stays the "main" country - it drives country
// inference from the location text and is what packing_list (a separate app)
// reads as the single country. Anything beyond that lives here as a plain
// array per form; only one of the add/edit modals is ever open at a time, so
// there's no need for anything fancier than one array per form.
let addExtraCountries = [];
let editExtraCountries = [];

function renderCountryChips(chipsEl, countries) {
  if (!chipsEl) return;
  chipsEl.innerHTML = countries
    .map((c) => `<span class="chip">${c}<button type="button" class="chip-remove" data-country="${c}" aria-label="Remove ${c}">✕</button></span>`)
    .join("");
}

function addExtraCountry(list, chipsEl, primarySelect, rawValue) {
  const value = String(rawValue || "").trim();
  if (!value) return list;
  // Case-insensitive match against the canonical list, so typing "france"
  // still resolves to "France" instead of being silently rejected or added
  // under the wrong casing.
  const canonical = RECOGNIZED_COUNTRIES.find((c) => c.toLowerCase() === value.toLowerCase());
  if (!canonical) return list;
  const primary = primarySelect?.value || "";
  if (canonical === primary || list.includes(canonical)) return list;
  const next = [...list, canonical];
  renderCountryChips(chipsEl, next);
  return next;
}

function removeExtraCountry(list, chipsEl, value) {
  const next = list.filter((c) => c !== value);
  renderCountryChips(chipsEl, next);
  return next;
}

window.addEventListener("error", (evt) => {
  // A bare "Script error." with no filename/line is the browser's opaque placeholder
  // for an exception thrown inside a cross-origin script (e.g. the Supabase CDN
  // bundle) — it carries zero actionable detail and is often just network flakiness
  // (poor wifi, a plane, etc.) rather than a real app bug. Log it, but don't alarm
  // the user with a toast that tells them nothing they can act on.
  const isOpaqueCrossOriginError = evt?.message === "Script error." && !evt?.filename && !evt?.lineno;
  if (isOpaqueCrossOriginError) {
    console.warn("[MHP] Suppressed opaque cross-origin script error (likely a network hiccup):", evt);
    return;
  }
  const msg = evt?.message || "Unknown runtime error";
  setStatusMessage(`App error: ${msg}`, true);
});

window.addEventListener("unhandledrejection", (evt) => {
  const msg = evt?.reason?.message || String(evt?.reason || "");
  if (!msg) {
    console.warn("[MHP] Suppressed uninformative promise rejection (likely a network hiccup):", evt);
    return;
  }
  setStatusMessage(`App error: ${msg}`, true);
});

function parseDate(dateText) {
  const [y, m, d] = dateText.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

function ordinalSuffix(day) {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return "th";
  const mod10 = day % 10;
  if (mod10 === 1) return "st";
  if (mod10 === 2) return "nd";
  if (mod10 === 3) return "rd";
  return "th";
}

function formatDayMonth(dateText) {
  if (!dateText) return "";
  const date = parseDate(dateText);
  const day = date.getDate();
  const month = date.toLocaleDateString("en-GB", { month: "long" });
  return `${day}${ordinalSuffix(day)} ${month}`;
}

function todayIsoLocal() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function setHolidayFormStatusDefault() {
  if (!el.holidayForm || !el.holidayForm.elements.status) return;
  const statusManual = el.holidayForm.dataset.statusManual === "true";
  if (statusManual) return;
  const endDate = String(el.holidayForm.elements.endDate?.value || "");
  if (!endDate) return;
  el.holidayForm.elements.status.value = endDate < todayIsoLocal() ? "happened" : "planning";
}

function addDays(date, days) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function monthName(idx) {
  return new Date(2000, idx, 1).toLocaleDateString("en-GB", { month: "long" });
}

function dateRange(start, end) {
  const out = [];
  let cur = new Date(start);
  while (cur <= end) {
    out.push(new Date(cur));
    cur = addDays(cur, 1);
  }
  return out;
}

function isWeekend(date) {
  const day = date.getDay();
  return day === 0 || day === 6;
}

function nthWeekdayOfMonth(year, monthIdx, weekday, nth) {
  const d = new Date(year, monthIdx, 1);
  let count = 0;
  while (d.getMonth() === monthIdx) {
    if (d.getDay() === weekday) {
      count++;
      if (count === nth) return new Date(d);
    }
    d.setDate(d.getDate() + 1);
  }
  return null;
}

function lastWeekdayOfMonth(year, monthIdx, weekday) {
  const d = new Date(year, monthIdx + 1, 0);
  while (d.getDay() !== weekday) {
    d.setDate(d.getDate() - 1);
  }
  return d;
}

function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31) - 1;
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month, day);
}

function observedIfWeekend(date) {
  const d = new Date(date);
  if (d.getDay() === 6) return addDays(d, 2);
  if (d.getDay() === 0) return addDays(d, 1);
  return d;
}

function getBankHolidaysEnglandWales(year) {
  const easter = easterSunday(year);
  const goodFriday = addDays(easter, -2);
  const easterMonday = addDays(easter, 1);

  const raw = [
    { name: "New Year's Day", date: observedIfWeekend(new Date(year, 0, 1)) },
    { name: "Good Friday", date: goodFriday },
    { name: "Easter Monday", date: easterMonday },
    { name: "Early May Bank Holiday", date: nthWeekdayOfMonth(year, 4, 1, 1) },
    { name: "Spring Bank Holiday", date: lastWeekdayOfMonth(year, 4, 1) },
    { name: "Summer Bank Holiday", date: lastWeekdayOfMonth(year, 7, 1) },
    { name: "Christmas Day", date: new Date(year, 11, 25) },
    { name: "Boxing Day", date: new Date(year, 11, 26) },
  ];

  const christmas = new Date(year, 11, 25);
  const boxing = new Date(year, 11, 26);
  if (christmas.getDay() === 6) {
    raw[6].date = new Date(year, 11, 27);
    raw[7].date = new Date(year, 11, 28);
  } else if (christmas.getDay() === 0) {
    raw[6].date = new Date(year, 11, 27);
    raw[7].date = new Date(year, 11, 26);
  } else if (boxing.getDay() === 6) {
    raw[7].date = new Date(year, 11, 28);
  } else if (boxing.getDay() === 0) {
    raw[7].date = new Date(year, 11, 28);
  }

  return raw.map((x) => ({ ...x, iso: formatDate(x.date) }));
}

// Work trips don't consume annual leave, so they're excluded here (and
// wherever else allowance is consumed) even though their peopleDays are
// still populated - that's what lets a work trip keep showing who's going
// and how many days in the table without eating into anyone's allowance.
function holidayDaysForPerson(name) {
  return holidaysForYear(state.year)
    .filter((h) => !h.isWorkTrip)
    .reduce((sum, h) => sum + (h.peopleDays[name] || 0), 0);
}

function holidayYear(holiday) {
  return parseDate(holiday.startDate).getFullYear();
}

function holidaysForYear(year) {
  return state.holidays.filter((h) => holidayYear(h) === year);
}

function tripLengthDays(holiday) {
  return calcTripLength(holiday.startDate, holiday.endDate, holiday.startHalf || "am", holiday.endHalf || "pm");
}

function getBankHolidaySet(year) {
  const custom = state.bankHolidays
    .filter((h) => Number(h.holidayYear) === year)
    .map((h) => h.holidayDate);
  if (custom.length) return new Set(custom);
  return new Set(getBankHolidaysEnglandWales(year).map((x) => x.iso));
}

function getBankHolidayNameMap(year) {
  const custom = state.bankHolidays
    .filter((h) => Number(h.holidayYear) === year)
    .sort((a, b) => a.holidayDate.localeCompare(b.holidayDate));
  if (custom.length) {
    const map = new Map();
    for (const h of custom) map.set(h.holidayDate, h.name);
    return map;
  }
  const defaults = getBankHolidaysEnglandWales(year);
  return new Map(defaults.map((h) => [h.iso, h.name]));
}

function bankHolidayNamesInRange(startDateText, endDateText) {
  const start = parseDate(startDateText);
  const end = parseDate(endDateText);
  if (end < start) return [];
  const out = [];
  const seen = new Set();
  const holidayMapByYear = new Map();
  for (const d of dateRange(start, end)) {
    const year = d.getFullYear();
    if (!holidayMapByYear.has(year)) holidayMapByYear.set(year, getBankHolidayNameMap(year));
    const iso = formatDate(d);
    const name = holidayMapByYear.get(year).get(iso);
    if (name && !seen.has(name)) {
      seen.add(name);
      out.push(name);
    }
  }
  return out;
}

function getNextBigHoliday() {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return state.holidays
    .filter((h) => parseDate(h.startDate) >= today)
    .filter((h) => tripLengthDays(h) > 7)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0] || null;
}

function businessDaysOffWork(startDateText, endDateText, startHalf = "am", endHalf = "pm") {
  if (!startDateText || !endDateText) return 0;
  const start = parseDate(startDateText);
  const end = parseDate(endDateText);
  if (end < start) return 0;

  const bankByYear = new Map();
  const isBankHoliday = (date) => {
    const year = date.getFullYear();
    if (!bankByYear.has(year)) bankByYear.set(year, getBankHolidaySet(year));
    return bankByYear.get(year).has(formatDate(date));
  };

  let count = 0;
  for (const d of dateRange(start, end)) {
    const weekend = isWeekend(d);
    const bank = isBankHoliday(d);
    if (!weekend && !bank) count += 1;
  }
  if (count === 0) return 0;
  const startIsWorkday = !isWeekend(start) && !isBankHoliday(start);
  const endIsWorkday = !isWeekend(end) && !isBankHoliday(end);
  if (startIsWorkday && startHalf === "pm") count -= 0.5;
  if (endIsWorkday && endHalf === "am") count -= 0.5;
  return Math.max(0, count);
}

function calcTripLength(startDateText, endDateText, startHalf = "am", endHalf = "pm") {
  if (!startDateText || !endDateText) return 0;
  const s = parseDate(startDateText);
  const e = parseDate(endDateText);
  if (e < s) return 0;
  let total = Math.round((e - s) / (1000 * 60 * 60 * 24)) + 1;
  if (startHalf === "pm") total -= 0.5;
  if (endHalf === "am") total -= 0.5;
  return Math.max(0, total);
}

function displayStatus(holiday) {
  const today = todayIsoLocal();
  if (holiday.endDate < today) return "completed";
  if (holiday.startDate <= today) return "in-progress";
  const normalized = String(holiday.status || "").toLowerCase();
  if (normalized === "ideation") return "planning";
  return HOLIDAY_STATUSES.includes(normalized) ? normalized : "planning";
}

// Every trip in a past year is inherently "completed" (its end date has already
// passed), so applying the "hide completed" toggle there would hide the whole year
// instead of just filtering out finished trips within it. Only let it take effect
// while looking at the current year or later — matches when the toggle is shown.
function hideCompletedAppliesToYear(year) {
  return state.hideCompleted && year >= new Date().getFullYear();
}

function mapHolidayRow(h) {
  return {
    id: h.id,
    location: h.location,
    country: h.country || "",
    // Falls back to the single country for a row saved before this column
    // existed, or one written by a stale client that only sent `country`.
    countries: Array.isArray(h.countries) && h.countries.length ? h.countries : (h.country ? [h.country] : []),
    startDate: h.start_date,
    endDate: h.end_date,
    startHalf: h.start_half || "am",
    endHalf: h.end_half || "pm",
    daysOffWork: Number(h.days_off_work ?? h.days),
    status: (String(h.status || "").toLowerCase() === "ideation") ? "planning" : (h.status || "planning"),
    peopleDays: h.people_days || {},
    isWorkTrip: Boolean(h.is_work_trip),
  };
}

// Re-fetches just one calendar year of holidays (matching holidayYear()'s own
// definition: the year of start_date) and splices it into state.holidays,
// rather than reloading everything. Adding, editing or deleting a trip only
// ever changes rows within one or two years, but the old reload pulled all
// 80+ holidays plus people/allowances/bank-holidays every time - none of
// which an edit to a single trip actually changes.
//
// The full array is kept, not replaced: renderCountryMap() needs every
// year's holidays to know which countries were visited "in the past" versus
// "this year" versus "due", so a holiday edit can never narrow state.holidays
// down to one year - it can only refresh one year's slice of it.
//
// On failure this deliberately leaves state.holidays as it was rather than
// clearing anything, so a flaky request degrades to "shows slightly stale
// data" instead of "shows nothing for a whole year".
async function reloadHolidaysForYear(year) {
  const { data, error } = await db
    .from("holidays")
    .select("*")
    .gte("start_date", `${year}-01-01`)
    .lt("start_date", `${year + 1}-01-01`)
    .order("start_date", { ascending: true });
  if (error) {
    setStatusMessage(`Could not refresh ${year}'s holidays: ${error.message}`, true);
    return;
  }
  const kept = state.holidays.filter((h) => holidayYear(h) !== year);
  const fresh = (data || []).map(mapHolidayRow);
  // Re-sort rather than append: renderHolidayTable() relies on state.holidays
  // already being start_date order (it never sorts holidaysForYear() itself),
  // and the merge above doesn't preserve that on its own.
  state.holidays = [...kept, ...fresh].sort((a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0));
}

async function loadData() {
  showPageLoading();
  try {
    if (!db) {
      setStatusMessage("App is not configured.", true);
      return;
    }

    // These four don't depend on each other, so fire them together instead
    // of one after another - four sequential round trips became one wait for
    // the slowest of the four.
    let [peopleDirectoryRes, peopleRes, holidaysRes, bankHolidaysRes] = await Promise.all([
      db.from("people").select("*").order("name", { ascending: true }),
      db.from("people_allowance").select("*").order("name", { ascending: true }),
      db.from("holidays").select("*").order("start_date", { ascending: true }),
      db.from("bank_holidays").select("*").order("holiday_date", { ascending: true }),
    ]);
    if (peopleDirectoryRes.error && (String(peopleDirectoryRes.error.code) === "42P01" || String(peopleDirectoryRes.error.code) === "PGRST204")) {
      peopleDirectoryRes = { data: [], error: null };
    }
    if (bankHolidaysRes.error && (String(bankHolidaysRes.error.code) === "PGRST204" || String(bankHolidaysRes.error.code) === "42P01" || String(bankHolidaysRes.error.code) === "42703")) {
      bankHolidaysRes = { data: [], error: null };
    }

    if (peopleRes.error || holidaysRes.error || bankHolidaysRes.error || peopleDirectoryRes.error) {
      const reason = peopleRes.error?.message || holidaysRes.error?.message || bankHolidaysRes.error?.message || peopleDirectoryRes.error?.message || "Unknown error";
      setStatusMessage(`Could not load data from Supabase: ${reason}`, true);
      return;
    }

    const allPeopleRows = (peopleRes.data || []).map((p) => ({
      id: p.id,
      name: p.name,
      standard: Number(p.standard_days),
      additional: Number(p.additional_days),
      allowanceYear: Number(p.allowance_year || state.year),
    }));
    const directoryNames = (peopleDirectoryRes.data || []).map((p) => p.name);
    const fallbackNames = allPeopleRows.map((p) => p.name);
    state.peopleNames = Array.from(new Set([...directoryNames, ...fallbackNames])).sort((a, b) => a.localeCompare(b));
    state.people = allPeopleRows.filter((p) => p.allowanceYear === state.year || Number.isNaN(p.allowanceYear));

    state.holidays = (holidaysRes.data || []).map(mapHolidayRow);
    state.bankHolidays = (bankHolidaysRes.data || []).map((h) => ({
      id: h.id,
      holidayYear: Number(h.holiday_year),
      holidayDate: h.holiday_date,
      name: h.name,
    }));
    if (!state.bankHolidays.some((h) => h.holidayYear === state.year)) {
      const defaults = getBankHolidaysEnglandWales(state.year).map((h) => ({
        holiday_year: state.year,
        holiday_date: h.iso,
        name: h.name,
      }));
      const saveDefaults = await db.from("bank_holidays").upsert(defaults, { onConflict: "holiday_year,holiday_date" });
      if (!saveDefaults.error) {
        const refreshed = await db.from("bank_holidays").select("*").eq("holiday_year", state.year).order("holiday_date", { ascending: true });
        if (!refreshed.error) {
          state.bankHolidays = state.bankHolidays
            .filter((h) => h.holidayYear !== state.year)
            .concat((refreshed.data || []).map((h) => ({
              id: h.id,
              holidayYear: Number(h.holiday_year),
              holidayDate: h.holiday_date,
              name: h.name,
            })));
        }
      }
    }
  } finally {
    hidePageLoading();
  }
}

function renderPeopleList() {
  if (!el.peopleList) return;
  if (!state.peopleNames.length) {
    el.peopleList.innerHTML = "<p>No people added yet.</p>";
    return;
  }
  el.peopleList.innerHTML = `
    <table>
      <thead><tr><th>Person</th><th>Action</th></tr></thead>
      <tbody>
        ${state.peopleNames.map((name) => `<tr><td>${name}</td><td><button type="button" class="remove-person" data-name="${name}">Remove</button></td></tr>`).join("")}
      </tbody>
    </table>
  `;
}

function renderPeopleSummary() {
  if (!state.peopleNames.length) {
    el.peopleSummary.innerHTML = "<p>No people added yet.</p>";
    el.peopleCheckboxes.innerHTML = "<p>Add people first.</p>";
    if (el.allowanceSummary) el.allowanceSummary.innerHTML = "";
    return;
  }

  const allowanceByName = new Map(state.people.map((p) => [p.name, p]));
  const isPastYear = state.year < new Date().getFullYear();
  const rows = state.peopleNames
    .map((name) => {
      const allowance = allowanceByName.get(name);
      const standard = allowance ? allowance.standard : 0;
      const additional = allowance ? allowance.additional : 0;
      const planned = holidayDaysForPerson(name);
      const total = standard + additional;
      const remaining = total - planned;
      const remainingClass = remaining < 0 ? "remaining-negative" : "";
      return `
      <tr>
        <td>${name}</td>
        <td>${standard}</td>
        <td>${additional}</td>
        <td>${total}</td>
        <td>${planned}</td>
        ${isPastYear ? "" : `<td class="${remainingClass}">${remaining}</td>`}
      </tr>`;
    })
    .join("");

  el.peopleSummary.innerHTML = `
    <p>Allowance for <strong>${state.year}</strong></p>
    <table>
      <thead>
        <tr>
          <th>Person</th>
          <th>Standard</th>
          <th>Additional</th>
          <th>Total Allowance</th>
          <th>Planned (${state.year})</th>
          ${isPastYear ? "" : `<th>Remaining (${state.year})</th>`}
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;

  renderPeopleCheckboxes();

  const summaryChips = isPastYear ? "" : state.peopleNames
    .map((name) => {
      const allowance = allowanceByName.get(name);
      const standard = allowance ? allowance.standard : 0;
      const additional = allowance ? allowance.additional : 0;
      const planned = holidayDaysForPerson(name);
      const total = standard + additional;
      const remaining = total - planned;
      const remainingClass = remaining < 0 ? "remaining-negative" : "";
      return `<span class="allowance-chip"><strong>${name}</strong>: <span class="${remainingClass}">${remaining}</span> remaining</span>`;
    })
    .join("");
  if (el.allowanceSummary) el.allowanceSummary.innerHTML = `<div class="allowance-summary">${summaryChips}<label class="heatmap-values-toggle"><input type="checkbox" id="heatmap-free-check" ${state.showHeatmapFree ? "checked" : ""} /><span>Weekend/BH</span></label><label class="heatmap-values-toggle"><input type="checkbox" id="heatmap-work-check" ${state.showHeatmapWork ? "checked" : ""} /><span>Work</span></label></div>`;
  if (el.allowanceYearLabel) el.allowanceYearLabel.textContent = String(state.year);
  if (el.allowancePerson) {
    const prevSelected = el.allowancePerson.value;
    el.allowancePerson.innerHTML = state.peopleNames.map((name) => `<option value="${name}">${name}</option>`).join("");
    if (prevSelected && state.peopleNames.includes(prevSelected)) {
      el.allowancePerson.value = prevSelected;
    }
  }
  syncAllowanceEditorFromSelection();
}

function renderPeopleCheckboxes(selectedNames = null) {
  const selectedSet = new Set(selectedNames || state.peopleNames);
  const addMarkup = state.peopleNames
    .map((name) => `<label><input type="checkbox" name="person" value="${name}" ${selectedSet.has(name) ? "checked" : ""} /> ${name}</label>`)
    .join("");
  const editMarkup = state.peopleNames
    .map((name) => `<label><input type="checkbox" name="editPerson" value="${name}" ${selectedSet.has(name) ? "checked" : ""} /> ${name}</label>`)
    .join("");
  if (el.peopleCheckboxes) el.peopleCheckboxes.innerHTML = addMarkup;
  if (el.editPeopleCheckboxes) el.editPeopleCheckboxes.innerHTML = editMarkup;
}

function syncAllowanceEditorFromSelection() {
  if (!el.personForm || !el.allowancePerson) return;
  const selectedName = String(el.allowancePerson.value || "");
  if (!selectedName) return;
  const existing = state.people.find((p) => p.name === selectedName);
  const standard = existing ? existing.standard : 28;
  const additional = existing ? existing.additional : 0;
  if (el.personForm.elements.standard) el.personForm.elements.standard.value = String(standard);
  if (el.personForm.elements.additional) el.personForm.elements.additional.value = String(additional);
}

function updateHolidayAllowanceWarning() {
  if (!el.holidayForm || !el.holidayAllowanceWarning) return;
  // Allowance tracking only matters for the current year onward — a trip already
  // in a past year is historical record-keeping, not something to warn about.
  if (state.year < new Date().getFullYear()) {
    el.holidayAllowanceWarning.classList.add("hidden");
    el.holidayAllowanceWarning.textContent = "";
    return;
  }
  if (el.holidayForm.elements.workTrip?.checked) {
    el.holidayAllowanceWarning.classList.add("hidden");
    el.holidayAllowanceWarning.textContent = "";
    return;
  }
  const daysOffWorkRaw = Number(el.holidayForm.elements.daysOffWork?.value || 0);
  const daysOffWork = Number.isFinite(daysOffWorkRaw) ? daysOffWorkRaw : 0;
  const selectedPeople = Array.from(el.holidayForm.querySelectorAll('input[name="person"]:checked')).map((n) => n.value);
  if (!selectedPeople.length || daysOffWork <= 0) {
    el.holidayAllowanceWarning.classList.add("hidden");
    el.holidayAllowanceWarning.textContent = "";
    return;
  }

  const allowanceByName = new Map(state.people.map((p) => [p.name, Number(p.standard || 0) + Number(p.additional || 0)]));
  const breaches = [];
  for (const name of selectedPeople) {
    const totalAllowance = Number(allowanceByName.get(name) || 0);
    const alreadyPlanned = Number(holidayDaysForPerson(name) || 0);
    const projected = alreadyPlanned + daysOffWork;
    const overBy = Number((projected - totalAllowance).toFixed(2));
    if (overBy > 0) breaches.push(`${name} (+${overBy})`);
  }

  if (!breaches.length) {
    el.holidayAllowanceWarning.classList.add("hidden");
    el.holidayAllowanceWarning.textContent = "";
    return;
  }

  el.holidayAllowanceWarning.textContent = `Allowance warning: ${breaches.join(", ")} would exceed available allowance.`;
  el.holidayAllowanceWarning.classList.remove("hidden");
}


function renderHolidayHeatmap() {
  if (!el.holidayHeatmap) return;
  const year = state.year;
  const PLOT_H = 280;  // ← Taller chart
  const HEATMAP_COLORS = ["#3b82f6", "#f87171", "#34d399", "#a78bfa", "#fbbf24", "#2dd4bf"];
  const colorFor = (name) => HEATMAP_COLORS[Math.max(0, state.peopleNames.indexOf(name)) % HEATMAP_COLORS.length];
  const fmtDays = (d) => (Number.isInteger(d) ? String(d) : d.toFixed(1));
  const showFree = state.showHeatmapFree;
  const showWork = state.showHeatmapWork;

  // Per person, per (start) month: days off work, plus the free (weekend/bank-holiday)
  // portion of each trip (= trip length minus days off work), plus days on a work
  // trip (its own bucket - it's not annual leave, so it never adds to worked/free).
  // Half days stay fractional.
  const monthPeople = Array.from({ length: 12 }, () => ({}));
  for (const h of holidaysForYear(year)) {
    const monthIdx = parseDate(h.startDate).getMonth();
    const tripLen = Math.max(0, tripLengthDays(h));
    const off = Number(h.daysOffWork || 0);
    const free = h.isWorkTrip ? 0 : Math.max(0, tripLen - off);
    for (const [name, days] of Object.entries(h.peopleDays || {})) {
      const w = Number(days) || 0;
      if (w <= 0 && free <= 0) continue;
      const slot = monthPeople[monthIdx][name] || (monthPeople[monthIdx][name] = { worked: 0, free: 0, work: 0 });
      if (h.isWorkTrip) {
        slot.work += w;
      } else {
        slot.worked += w;
        slot.free += free;
      }
    }
  }
  const peopleInChart = state.peopleNames.filter((n) =>
    monthPeople.some((m) => (m[n]?.worked || 0) > 0 || (showWork && (m[n]?.work || 0) > 0) || (showFree && (m[n]?.free || 0) > 0))
  );

  // Scale to the tallest single bar (worked, plus work/free when shown), not the month sum.
  let maxBar = 1;
  for (const m of monthPeople) {
    for (const slot of Object.values(m)) {
      maxBar = Math.max(maxBar, slot.worked + (showWork ? slot.work : 0) + (showFree ? slot.free : 0));
    }
  }
  // Pick a tidy axis step (1/2/5 × 10ⁿ) that fits the displayed maximum.
  const rough = maxBar / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(rough || 1)));
  const frac = rough / pow;
  const step = (frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10) * pow;
  const niceMax = Math.max(step, Math.ceil(maxBar / step) * step);
  const ticks = [];
  for (let v = 0; v <= niceMax + 1e-9; v += step) ticks.push(Math.round(v * 100) / 100);

  const todayDate = parseDate(todayIsoLocal());
  const isPastYear = year < new Date().getFullYear();
  const isPastMonth = (idx) => !isPastYear && new Date(year, idx + 1, 0) < todayDate;

  const monthShort = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const monthFull = ["January","February","March","April","May","June","July","August","September","October","November","December"];

  const yTickMarkup = ticks
    .map((v) => `<span style="bottom:${((v / niceMax) * PLOT_H).toFixed(2)}px">${fmtDays(v)}</span>`)
    .join("");
  const yGridMarkup = ticks
    .map((v) => `<span class="y-grid-line" style="bottom:${((v / niceMax) * PLOT_H).toFixed(2)}px"></span>`)
    .join("");

  const bars = monthShort
    .map((label, idx) => {
      const perPerson = monthPeople[idx];
      const past = isPastMonth(idx);
      const personBars = peopleInChart
        .filter((n) => (perPerson[n]?.worked || 0) > 0 || (showWork && (perPerson[n]?.work || 0) > 0) || (showFree && (perPerson[n]?.free || 0) > 0))
        .map((n) => {
          const { worked = 0, free = 0, work = 0 } = perPerson[n] || {};
          const workedH = (worked / niceMax) * PLOT_H;
          const freeH = showFree ? (free / niceMax) * PLOT_H : 0;
          const workH = showWork ? (work / niceMax) * PLOT_H : 0;
          const freeSeg = freeH > 0
            ? `<div class="seg seg-free" style="height:${freeH.toFixed(2)}px;--seg-color:${colorFor(n)}"></div>`
            : "";
          const workSeg = workH > 0
            ? `<div class="seg seg-work" style="height:${workH.toFixed(2)}px"></div>`
            : "";
          return `<div class="person-bar"><div class="seg seg-worked" style="height:${workedH.toFixed(2)}px;background:${colorFor(n)}"></div>${freeSeg}${workSeg}</div>`;
        })
        .join("");
      return `<div class="month-bar-wrap${past ? " month-past" : ""}" data-month="${idx}"><div class="month-group">${personBars}</div></div>`;
    })
    .join("");

  const monthLabels = monthShort
    .map((label, idx) => `<span class="${isPastMonth(idx) ? "month-past" : ""}">${label}</span>`)
    .join("");

  const legendPeople = peopleInChart.length
    ? peopleInChart.map((n) => `<span><span class="legend-swatch" style="background:${colorFor(n)}"></span>${n}</span>`).join("")
    : `<span>No holiday booked yet for ${year}</span>`;
  const freeLegend = showFree
    ? `<span><span class="legend-swatch legend-free"></span>Weekend / bank holiday</span>`
    : "";
  // A work trip is normally one person, not the household, so the legend
  // names who it was rather than a single unattributed "Work trip" swatch.
  const peopleWithWorkTrip = showWork ? state.peopleNames.filter((n) => monthPeople.some((m) => (m[n]?.work || 0) > 0)) : [];
  const workLegend = peopleWithWorkTrip
    .map((n) => `<span><span class="legend-swatch legend-work"></span>${n} Work Trip</span>`)
    .join("");

  el.holidayHeatmap.innerHTML = `
    <div class="heatmap-wrap">
      <div class="heatmap-head">
        <p><strong>Days Off Work By Month</strong></p>
      </div>
      <div class="intensity-chart-wrap" style="--plot-h:${PLOT_H}px">
        <div class="intensity-y-label" aria-hidden="true">Days</div>
        <div></div>
        <div class="intensity-y-axis" aria-hidden="true">
          ${yTickMarkup}
        </div>
        <div class="intensity-plot-wrap">
          <div class="intensity-plot">
            <div class="intensity-y-grid" aria-hidden="true">${yGridMarkup}</div>
            <div class="month-intensity-chart">${bars}</div>
          </div>
          <div class="month-labels">${monthLabels}</div>
          <div class="heatmap-tooltip" hidden></div>
        </div>
      </div>
      <div class="heatmap-legend">
        ${legendPeople}
        ${freeLegend}
        ${workLegend}
      </div>
    </div>
  `;

  // --- Interactivity: real-time hover tooltip + free-days toggle ---
  const chart = el.holidayHeatmap.querySelector(".month-intensity-chart");
  const plotWrap = el.holidayHeatmap.querySelector(".intensity-plot-wrap");
  const tip = el.holidayHeatmap.querySelector(".heatmap-tooltip");

  if (chart && plotWrap && tip) {
    const showTip = (e) => {
      const wrap = e.target.closest(".month-bar-wrap");
      if (!wrap) {
        tip.hidden = true;
        return;
      }
      const idx = Number(wrap.dataset.month);
      const perPerson = monthPeople[idx];
      const participants = peopleInChart.filter((n) => (perPerson[n]?.worked || 0) > 0 || (showWork && (perPerson[n]?.work || 0) > 0));
      const rows = participants.length
        ? participants
            .map((n) => {
              const { worked = 0, free = 0, work = 0 } = perPerson[n];
              const freeBit = showFree && free > 0 ? ` <span class="tip-muted">+${fmtDays(free)} free</span>` : "";
              const offBit = worked > 0 ? `<strong>${fmtDays(worked)}</strong> off${freeBit}` : "";
              const workBit = showWork && work > 0 ? `<span class="tip-muted">${worked > 0 ? ", " : ""}${fmtDays(work)} on work trip</span>` : "";
              return `<div class="tip-row"><span class="tip-dot" style="background:${colorFor(n)}"></span>${n}: ${offBit}${workBit}</div>`;
            })
            .join("")
        : `<div class="tip-row tip-muted">No holiday booked</div>`;
      tip.innerHTML = `<div class="tip-date">${monthFull[idx]}${isPastMonth(idx) ? " (past)" : ""}</div>${rows}`;
      tip.hidden = false;

      const plotRect = plotWrap.getBoundingClientRect();
      const tipW = tip.offsetWidth;
      let left = e.clientX - plotRect.left + 14;
      if (left + tipW > plotRect.width) left = e.clientX - plotRect.left - tipW - 14;
      tip.style.left = `${Math.max(0, left)}px`;
      tip.style.top = `${Math.max(0, e.clientY - plotRect.top - 8)}px`;
    };
    chart.addEventListener("pointermove", showTip);
    chart.addEventListener("pointerdown", showTip);
    chart.addEventListener("pointerleave", () => { tip.hidden = true; });
  }

  const freeCheck = document.getElementById("heatmap-free-check");
  if (freeCheck) {
    freeCheck.addEventListener("change", () => {
      state.showHeatmapFree = freeCheck.checked;
      writeHeatmapFreePref(freeCheck.checked);
      renderHolidayHeatmap();
    });
  }
  const workCheck = document.getElementById("heatmap-work-check");
  if (workCheck) {
    workCheck.addEventListener("change", () => {
      state.showHeatmapWork = workCheck.checked;
      writeHeatmapWorkPref(workCheck.checked);
      renderHolidayHeatmap();
    });
  }
}

function renderHolidayBurndown() {
  if (!el.holidayBurndown) return;
  if (state.year < new Date().getFullYear()) {
    el.holidayBurndown.innerHTML = "";
    return;
  }
  const year = state.year;
  const peopleNames = state.peopleNames;

  if (!peopleNames.length) {
    el.holidayBurndown.innerHTML = "";
    return;
  }

  const allowanceByName = new Map(state.people.map((p) => [p.name, p.standard + p.additional]));
  const holidaysThisYear = holidaysForYear(year).sort((a, b) => a.startDate.localeCompare(b.startDate));

  const today = todayIsoLocal();
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const yearStartDate = parseDate(yearStart);
  const yearEndDate = parseDate(yearEnd);
  const totalYearDays = Math.round((yearEndDate - yearStartDate) / (1000 * 60 * 60 * 24));

  // Wide aspect so the SVG scales to fill the full panel width (viewBox-driven,
  // matching the bold framing of the intensity chart above).
  // On a phone the 1000-wide viewBox shrinks to ~0.35x, leaving labels ~4px tall.
  // Use a narrower, taller viewBox with bigger type and thicker lines there so
  // it scales to roughly 1:1 instead.
  const narrow = (el.holidayBurndown.clientWidth || window.innerWidth) < 640;
  const W = narrow ? 400 : 1000, H = narrow ? 340 : 320;
  const padL = narrow ? 36 : 52, padR = narrow ? 10 : 18, padT = narrow ? 40 : 34, padB = narrow ? 36 : 34;
  const fsY = narrow ? 13 : 11, fsX = narrow ? 13 : 12, fsDays = narrow ? 13 : 10;
  const lineW = narrow ? 4 : 3;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;

  const offsetForDate = (dateStr) => {
    const clamped = dateStr < yearStart ? yearStart : dateStr > yearEnd ? yearEnd : dateStr;
    return Math.round((parseDate(clamped) - yearStartDate) / (1000 * 60 * 60 * 24));
  };
  const xForOffset = (off) => padL + (off / totalYearDays) * chartW;
  const xFor = (dateStr) => xForOffset(offsetForDate(dateStr));

  const maxAllowance = Math.max(...peopleNames.map((n) => allowanceByName.get(n) || 0), 10);
  // Tidy step function matching intensity chart: 1/2/5 × 10ⁿ
  const rough = maxAllowance / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(rough || 1)));
  const frac = rough / pow;
  const yStep = (frac <= 1 ? 1 : frac <= 2 ? 2 : frac <= 5 ? 5 : 10) * pow;
  const yMax = Math.max(yStep, Math.ceil(maxAllowance / yStep) * yStep);
  const yTicks = [];
  for (let v = 0; v <= yMax + 1e-9; v += yStep) yTicks.push(Math.round(v * 100) / 100);

  const yFor = (v) => padT + chartH - Math.max(0, Math.min(v / yMax, 1)) * chartH;

  const COLORS = ["#3b82f6", "#f87171", "#34d399", "#a78bfa", "#fbbf24", "#2dd4bf"];

  const todayInYear = today >= yearStart && today <= yearEnd;
  const todayOffset = offsetForDate(today <= yearEnd ? today : yearEnd);

  // Per-person model: remaining balance at any day offset.
  const people = peopleNames.map((name, idx) => {
    const allowance = allowanceByName.get(name) || 0;
    const color = COLORS[idx % COLORS.length];
    const events = holidaysThisYear
      .filter((h) => !h.isWorkTrip && Number(h.peopleDays?.[name] || 0) > 0)
      .map((h) => ({
        days: Number(h.peopleDays[name]),
        startOffset: offsetForDate(h.startDate),
        endOffset: offsetForDate(h.endDate),
      }))
      .sort((a, b) => a.startOffset - b.startOffset);

    // Consumption ramps linearly across each trip's days rather than dropping all at once.
    const balanceAtOffset = (off) => {
      let bal = allowance;
      for (const ev of events) {
        if (off >= ev.endOffset) {
          bal -= ev.days;
        } else if (off > ev.startOffset) {
          const span = ev.endOffset - ev.startOffset;
          bal -= ev.days * (span > 0 ? (off - ev.startOffset) / span : 1);
        }
      }
      return bal;
    };

    return { name, idx, allowance, color, events, balanceAtOffset };
  });

  // Burndown lines: usage slopes down across each trip's span; solid up to today, dotted after.
  const linesMarkup = people.map((p) => {
    // Vertex path of (offset, balance): flat between trips, sloped during each trip.
    const verts = [{ off: 0, bal: p.allowance }];
    let balance = p.allowance;
    for (const ev of p.events) {
      verts.push({ off: ev.startOffset, bal: balance });
      balance -= ev.days;
      verts.push({ off: ev.endOffset, bal: balance });
    }
    verts.push({ off: totalYearDays, bal: balance });

    // Split the path at today, interpolating a vertex on any segment that straddles it.
    const tOff = todayOffset;
    const solidPts = [];
    const dottedPts = [];
    const addToSide = (off, bal) => {
      const pt = `${xForOffset(off).toFixed(1)},${yFor(bal).toFixed(1)}`;
      if (off <= tOff) solidPts.push(pt);
      if (off >= tOff) dottedPts.push(pt);
    };

    addToSide(verts[0].off, verts[0].bal);
    for (let i = 1; i < verts.length; i++) {
      const a = verts[i - 1];
      const b = verts[i];
      if (a.off < tOff && b.off > tOff && b.off !== a.off) {
        const t = (tOff - a.off) / (b.off - a.off);
        addToSide(tOff, a.bal + (b.bal - a.bal) * t);
      }
      addToSide(b.off, b.bal);
    }

    const poly = (pts, dash) =>
      pts.length >= 2
        ? `<polyline points="${pts.join(" ")}" fill="none" stroke="${p.color}" stroke-width="${lineW}" stroke-linecap="round" stroke-linejoin="round"${dash ? ` stroke-dasharray="2,${narrow ? 9 : 7}"` : ""}/>`
        : "";

    return poly(solidPts, false) + poly(dottedPts, true);
  }).join("");

  // Y grid + ticks: dashed lines + labels matching the intensity chart's grid style.
  const yAxis = yTicks.map((val) => {
    const y = yFor(val);
    return `<line x1="${padL}" y1="${y}" x2="${padL + chartW}" y2="${y}" stroke="rgba(17,17,17,0.25)" stroke-width="1" stroke-dasharray="4,4"/>
            <text x="${padL - 6}" y="${y + 4}" font-size="${fsY}" text-anchor="end" fill="var(--muted)" font-family="inherit">${val}</text>`;
  }).join("");

  // X axis: month labels along the bottom.
  const MONTH_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const xAxis = MONTH_SHORT.map((label, i) => {
    const x = xFor(formatDate(new Date(year, i, 1)));
    const shown = narrow ? label[0] : label;
    return `<text x="${x}" y="${padT + chartH + (narrow ? 22 : 20)}" font-size="${fsX}" text-anchor="middle" fill="var(--muted)" font-family="inherit">${shown}</text>`;
  }).join("");

  // Bold black L-frame (left + bottom axis) echoing the bordered bars, with "Days" above the top tick.
  const frame = `
    <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + chartH}" stroke="var(--line-strong)" stroke-width="2"/>
    <line x1="${padL}" y1="${padT + chartH}" x2="${padL + chartW}" y2="${padT + chartH}" stroke="var(--line-strong)" stroke-width="2"/>
    <text x="${padL - 6}" y="${padT - 14}" font-size="${fsDays}" font-weight="700" text-anchor="end" fill="var(--text)" font-family="inherit">Days</text>`;

  // Today marker
  const todayLine = todayInYear
    ? `<line x1="${xForOffset(todayOffset)}" y1="${padT}" x2="${xForOffset(todayOffset)}" y2="${padT + chartH}" stroke="var(--warn)" stroke-width="2" stroke-dasharray="5,4"/>`
    : "";

  // Transparent overlay + crosshair guide drive the hover tooltip.
  const overlay = `<rect id="burndown-overlay" x="${padL}" y="${padT}" width="${chartW}" height="${chartH}" fill="transparent" style="cursor:crosshair"/>`;
  const guide = `<line id="burndown-guide" x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + chartH}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="2,3" opacity="0" pointer-events="none"/>`;

  const swatches = peopleNames.map((name, idx) => {
    const color = COLORS[idx % COLORS.length];
    return `<span><span class="legend-swatch" style="background:${color}"></span>${name}</span>`;
  }).join("");

  el.holidayBurndown.innerHTML = `
    <div class="burndown-wrap">
      <p><strong>Holiday Allowance Burndown</strong></p>
      <div class="burndown-chart-scroll">
        <svg class="burndown-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Remaining holiday allowance burned down over ${year}">
          ${yAxis}
          ${frame}
          ${xAxis}
          ${todayLine}
          ${linesMarkup}
          ${guide}
          ${overlay}
        </svg>
        <div class="burndown-tooltip" hidden></div>
      </div>
      <div class="heatmap-legend">
        ${swatches}
      </div>
    </div>
  `;

  // --- Interactivity: hover tooltip + toggle ---
  const svg = el.holidayBurndown.querySelector(".burndown-svg");
  const overlayEl = el.holidayBurndown.querySelector("#burndown-overlay");
  const guideEl = el.holidayBurndown.querySelector("#burndown-guide");
  const tip = el.holidayBurndown.querySelector(".burndown-tooltip");
  const scrollWrap = el.holidayBurndown.querySelector(".burndown-chart-scroll");

  if (svg && overlayEl && guideEl && tip && scrollWrap) {
    const moveHandler = (clientX) => {
      const rect = svg.getBoundingClientRect();
      const scale = rect.width / W;
      const xSvg = Math.max(padL, Math.min(padL + chartW, (clientX - rect.left) / scale));
      const fraction = (xSvg - padL) / chartW;
      const off = Math.round(fraction * totalYearDays);

      guideEl.setAttribute("x1", xSvg);
      guideEl.setAttribute("x2", xSvg);
      guideEl.setAttribute("opacity", "0.6");

      const dateIso = formatDate(addDays(yearStartDate, off));
      const rows = people.map((p) => {
        const remaining = p.balanceAtOffset(off);
        return `<div class="tip-row"><span class="tip-dot" style="background:${p.color}"></span>${p.name}: <strong>${Number(remaining.toFixed(2))}</strong> left</div>`;
      }).join("");

      tip.innerHTML = `<div class="tip-date">${formatDayMonth(dateIso)}</div>${rows}`;
      tip.hidden = false;

      // Position the tooltip near the cursor within the scroll wrap, flipping side near the right edge.
      const wrapRect = scrollWrap.getBoundingClientRect();
      const tipW = tip.offsetWidth;
      let left = clientX - wrapRect.left + scrollWrap.scrollLeft + 14;
      if (left + tipW > scrollWrap.scrollLeft + wrapRect.width) {
        left = clientX - wrapRect.left + scrollWrap.scrollLeft - tipW - 14;
      }
      tip.style.left = `${Math.max(0, left)}px`;
      tip.style.top = `8px`;
    };

    overlayEl.addEventListener("pointermove", (e) => moveHandler(e.clientX));
    overlayEl.addEventListener("pointerdown", (e) => moveHandler(e.clientX));
    overlayEl.addEventListener("pointerleave", () => {
      guideEl.setAttribute("opacity", "0");
      tip.hidden = true;
    });
  }
}

// ── World map (TopoJSON) ──────────────────────────────────────────

function projectPointRaw(lon, lat) {
  return [(lon + 180) * (WORLD_MAP_W / 360), (90 - lat) * (WORLD_MAP_H / 180)];
}

// `exaggerate` (optional) scales a point outward from a fixed pixel anchor
// ({cx, cy, factor}) — used to nudge small island nations up to a more visible
// size without moving where they sit on the map.
function projectLonLat(lon, lat, exaggerate) {
  let [x, y] = projectPointRaw(lon, lat);
  if (exaggerate) {
    x = exaggerate.cx + (x - exaggerate.cx) * exaggerate.factor;
    y = exaggerate.cy + (y - exaggerate.cy) * exaggerate.factor;
  }
  return `${x.toFixed(2)},${y.toFixed(2)}`;
}

function decodeTopoJsonArcs(topology) {
  const { scale = [1, 1], translate = [0, 0] } = topology.transform || {};
  return topology.arcs.map((arc) => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return [x * scale[0] + translate[0], y * scale[1] + translate[1]];
    });
  });
}

function arcCoords(arcs, index) {
  const i = index < 0 ? ~index : index;
  const coords = arcs[i];
  return index < 0 ? coords.slice().reverse() : coords;
}

function ringToPath(arcs, ringArcIndices, exaggerate) {
  let points = [];
  ringArcIndices.forEach((idx, i) => {
    const seg = arcCoords(arcs, idx);
    points = points.concat(i === 0 ? seg : seg.slice(1));
  });
  if (points.length < 2) return "";

  // Break the ring wherever it crosses the antimeridian (longitude jumps by > 180°)
  // so a country that wraps the edge of an equirectangular map (Russia, Fiji,
  // Antarctica) renders as separate pieces instead of one streak connecting its
  // far-east and far-west halves straight across the map.
  const segments = [[points[0]]];
  for (let i = 1; i < points.length; i++) {
    if (Math.abs(points[i][0] - points[i - 1][0]) > 180) segments.push([]);
    segments[segments.length - 1].push(points[i]);
  }

  // A ring is a closed loop — its last point is adjacent to its first. If a ring
  // crosses the antimeridian and later crosses back (Russia's coastline exits
  // past Chukotka then re-enters further south), the piece before the first
  // crossing and the piece after the last one are the same continuous piece,
  // not two separate shapes — merge them. Otherwise each gets auto-closed
  // independently with a straight line back to its own start, which for Russia
  // drew a bogus diagonal wedge from Chukotka down to Vladivostok, cutting
  // across the sea north of Japan.
  if (segments.length > 1) {
    const first = points[0];
    const last = points[points.length - 1];
    if (Math.abs(first[0] - last[0]) <= 180) {
      const firstSeg = segments.shift();
      segments[segments.length - 1] = segments[segments.length - 1].concat(firstSeg);
    }
  }

  return segments
    .filter((seg) => seg.length >= 2)
    .map((seg) => {
      const [first, ...rest] = seg;
      const line = rest.map(([lon, lat]) => projectLonLat(lon, lat, exaggerate)).join("L");
      return `M${projectLonLat(first[0], first[1], exaggerate)}L${line}Z`;
    })
    .join(" ");
}

function keepMapPolygon(arcs, poly, countryName) {
  const zones = MAP_TERRITORY_EXCLUSIONS[countryName];
  if (!zones) return true;
  // Sample the first point of the polygon's outer ring — good enough to place a
  // disjoint overseas piece without walking every point in it.
  const [lon, lat] = arcCoords(arcs, poly[0][0])[0];
  return !zones.some((z) => lon >= z.lonMin && lon <= z.lonMax && lat >= z.latMin && lat <= z.latMax);
}

function geometryToPath(arcs, geometry, countryName, exaggerate) {
  if (geometry.type === "Polygon") {
    return geometry.arcs.map((ring) => ringToPath(arcs, ring, exaggerate)).join(" ");
  }
  if (geometry.type === "MultiPolygon") {
    return geometry.arcs
      .filter((poly) => keepMapPolygon(arcs, poly, countryName))
      .map((poly) => poly.map((ring) => ringToPath(arcs, ring, exaggerate)).join(" "))
      .join(" ");
  }
  return "";
}

// Bounding box (in degrees) of a feature's kept geometry — used to detect countries
// that render too small to see (small island nations, microstates) so a fallback
// marker dot can be placed at their center.
function geometryFootprint(arcs, geometry, countryName) {
  // Full bounding box across every kept point, used only to size-tier the country
  // (tiny/small/normal). A country that itself wraps the antimeridian (Russia) or
  // has scattered pieces on both sides of it (the US's Aleutians) measures an
  // inflated width here, but that only ever pushes it toward "not small" — it
  // can't produce a false "tiny", so this half doesn't need antimeridian handling.
  let lonMin = Infinity, lonMax = -Infinity, latMin = Infinity, latMax = -Infinity;

  // Per-polygon-component longitudes, to anchor the label/marker at the center of
  // the *largest single landmass* rather than averaging every point across every
  // component. Averaging across components is what breaks down for split-apart
  // geometry: the US's Aleutian islands sit past the dateline near +173°..+180°
  // while the mainland sits at -125°..-65°, so a naive min/max average lands the
  // centroid near 0° longitude — the Atlantic, off the coast of Europe.
  const components = [];
  let currentComponent = null;
  const visitRing = (ring) => {
    for (const idx of ring) {
      for (const [lon, lat] of arcCoords(arcs, idx)) {
        if (lon < lonMin) lonMin = lon;
        if (lon > lonMax) lonMax = lon;
        if (lat < latMin) latMin = lat;
        if (lat > latMax) latMax = lat;
        currentComponent.lons.push(lon);
        if (lat < currentComponent.latMin) currentComponent.latMin = lat;
        if (lat > currentComponent.latMax) currentComponent.latMax = lat;
      }
    }
  };
  const visitComponent = (rings) => {
    currentComponent = { lons: [], latMin: Infinity, latMax: -Infinity };
    rings.forEach(visitRing);
    if (currentComponent.lons.length) components.push(currentComponent);
  };

  if (geometry.type === "Polygon") {
    visitComponent(geometry.arcs);
  } else if (geometry.type === "MultiPolygon") {
    geometry.arcs.filter((poly) => keepMapPolygon(arcs, poly, countryName)).forEach((poly) => visitComponent(poly));
  }
  if (!Number.isFinite(lonMin) || !components.length) return null;

  const main = components.reduce((a, b) => (b.lons.length > a.lons.length ? b : a));
  const mainLonMin = Math.min(...main.lons);
  const mainLonMax = Math.max(...main.lons);
  // A single component can itself straddle the antimeridian (Russia's mainland
  // runs from the Baltic across to Alaska in one ring) — compare the normal
  // bounding width against the width after shifting negative longitudes by 360°
  // and keep whichever framing is narrower, which correctly identifies the true
  // extent instead of measuring the gap across the ±180° seam as if it were land.
  const shifted = main.lons.map((lon) => (lon < 0 ? lon + 360 : lon));
  const shiftedMin = Math.min(...shifted);
  const shiftedMax = Math.max(...shifted);
  const useShifted = shiftedMax - shiftedMin < mainLonMax - mainLonMin;
  let lonMid = useShifted ? (shiftedMin + shiftedMax) / 2 : (mainLonMin + mainLonMax) / 2;
  if (lonMid > 180) lonMid -= 360;

  return { lonMid, latMid: (main.latMin + main.latMax) / 2, widthDeg: lonMax - lonMin, heightDeg: latMax - latMin };
}

async function loadWorldMap() {
  // On a slow/flaky connection (e.g. in-flight wifi) a hung fetch would otherwise
  // leave the panel stuck on "Loading map…" forever with no feedback.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  let res;
  try {
    res = await fetch(WORLD_MAP_URL, { signal: controller.signal });
  } catch (err) {
    throw new Error(err?.name === "AbortError" ? "Timed out loading the world map" : "Network error loading the world map");
  } finally {
    clearTimeout(timeout);
  }
  if (!res.ok) throw new Error(`Could not load world map (${res.status})`);
  const topology = await res.json();
  const arcs = decodeTopoJsonArcs(topology);
  const geometries = topology.objects?.countries?.geometries || [];
  const fromGeometries = geometries
    .map((geometry) => {
      const name = geometry.properties?.name || "";
      const footprint = geometryFootprint(arcs, geometry, name);
      let marker = null;
      let exaggerate = null;
      let labelPos = null;
      if (footprint) {
        const widthPx = footprint.widthDeg * (WORLD_MAP_W / 360);
        const heightPx = footprint.heightDeg * (WORLD_MAP_H / 180);
        const maxPx = Math.max(widthPx, heightPx);
        const [cx, cy] = projectPointRaw(footprint.lonMid, footprint.latMid);
        labelPos = { cx, cy };
        if (maxPx < MAP_TINY_COUNTRY_PX) {
          marker = { cx, cy };
        } else if (maxPx < MAP_SMALL_COUNTRY_PX) {
          exaggerate = { cx, cy, factor: MAP_SMALL_EXAGGERATION };
        }
      }
      const d = geometryToPath(arcs, geometry, name, exaggerate);
      return { name, d, marker, labelPos };
    })
    .filter((f) => f.name && f.d);

  const phantoms = MAP_PHANTOM_COUNTRIES.map((p) => {
    const [cx, cy] = projectPointRaw(p.lon, p.lat);
    return { name: p.name, d: "", marker: { cx, cy }, labelPos: { cx, cy } };
  });

  return [...fromGeometries, ...phantoms];
}

let worldMapPromise = null;
function ensureWorldMapLoaded() {
  if (!worldMapPromise) {
    worldMapPromise = loadWorldMap()
      .then((features) => {
        state.worldMapFeatures = features;
        state.worldMapNameIndex = new Map(features.map((f) => [normalizeMapCountryName(f.name), f.name]));
        renderCountryMap();
      })
      .catch((err) => {
        console.error("[MHP] Failed to load world map:", err);
        if (el.countryMap) el.countryMap.innerHTML = `<p class="map-loading">Could not load the world map.</p>`;
      });
  }
  return worldMapPromise;
}

// Renders each feature's label offset from its country (with a leader line back to
// it) and nudged around a ring of candidate positions to avoid overlapping any
// label already placed — labels never sit directly on top of their country, and
// with many visited countries clustered together (the Caribbean, the Balkans),
// a naive "label at the centroid" approach overlaps badly.
const MAP_LABEL_RADII = [9, 15, 21, 28, 36, 45];
const MAP_LABEL_ANGLE_STEP_DEG = 30;
const MAP_LABEL_PADDING = 1.5;

function placeMapLabels(labelsGroup, features) {
  // Pass 1: place plain text nodes at their country's anchor so their real
  // rendered size (font metrics, per-character width) can be measured.
  labelsGroup.innerHTML = features
    .map((f) => `<text class="map-country-label map-country-label-${f.category}" x="${f.labelPos.cx.toFixed(2)}" y="${f.labelPos.cy.toFixed(2)}">${f.name}</text>`)
    .join("");

  const textEls = Array.from(labelsGroup.querySelectorAll(".map-country-label"));
  const placedBoxes = [];
  const lines = [];

  textEls.forEach((textEl, i) => {
    const { cx, cy } = features[i].labelPos;
    const bbox = textEl.getBBox();
    const halfW = bbox.width / 2 + MAP_LABEL_PADDING;
    const halfH = bbox.height / 2 + MAP_LABEL_PADDING;
    const boxAt = (x, y) => ({ left: x - halfW, right: x + halfW, top: y - halfH, bottom: y + halfH });
    const overlapsAny = (box) =>
      placedBoxes.some((b) => box.left < b.right && box.right > b.left && box.top < b.bottom && box.bottom > b.top);

    let chosen = null;
    for (const r of MAP_LABEL_RADII) {
      for (let deg = 0; deg < 360; deg += MAP_LABEL_ANGLE_STEP_DEG) {
        const rad = (deg * Math.PI) / 180;
        const x = cx + r * Math.cos(rad);
        const y = cy + r * Math.sin(rad);
        const box = boxAt(x, y);
        if (!overlapsAny(box)) {
          chosen = { x, y, box };
          break;
        }
      }
      if (chosen) break;
    }
    if (!chosen) {
      // Every candidate ring collided with something — fall back to the widest
      // ring rather than dropping the label; a little overlap beats no label.
      const r = MAP_LABEL_RADII[MAP_LABEL_RADII.length - 1];
      const x = cx + r;
      const y = cy;
      chosen = { x, y, box: boxAt(x, y) };
    }

    placedBoxes.push(chosen.box);
    textEl.setAttribute("x", chosen.x.toFixed(2));
    textEl.setAttribute("y", chosen.y.toFixed(2));
    lines.push(`<line class="map-label-line" x1="${cx.toFixed(2)}" y1="${cy.toFixed(2)}" x2="${chosen.x.toFixed(2)}" y2="${chosen.y.toFixed(2)}"></line>`);
  });

  labelsGroup.insertAdjacentHTML("afterbegin", lines.join(""));
}

function renderCountryMap() {
  if (!el.countryMap) return;
  if (!state.worldMapFeatures) {
    el.countryMap.innerHTML = `<div class="map-loading"><div class="map-spinner"></div><span>Loading map…</span></div>`;
    ensureWorldMapLoaded();
    return;
  }

  const year = state.year;
  const today = todayIsoLocal();
  // matched map country name -> { past, current, due, trips }
  // "current" = trips in the selected year that have already started (including
  // ones still in progress today, not just fully finished ones); "due" = trips
  // still upcoming in the selected year. Trips in years after the selected year
  // aren't categorized — "due" only reflects what's due within the year being viewed.
  const statusByCountry = new Map();
  for (const h of state.holidays) {
    // A trip spanning several countries counts toward every one of them -
    // each gets its own map entry, all sharing this trip's same past/
    // current/due classification and the same trips-list line.
    const countries = (h.countries && h.countries.length ? h.countries : [h.country])
      .map((c) => String(c || "").trim())
      .filter(Boolean);
    if (!countries.length) continue;
    const hYear = holidayYear(h);
    for (const country of countries) {
      const mapName = matchCountryToMapName(country, state.worldMapNameIndex);
      if (!mapName) continue;
      const entry = statusByCountry.get(mapName) || { past: false, current: false, due: false, trips: [], workOnly: true };
      if (hYear < year) entry.past = true;
      else if (hYear === year) {
        if (h.startDate <= today) entry.current = true;
        else entry.due = true;
      }
      // A country stays "work" on the map only while every trip that's
      // touched it so far was a work trip - one real holiday there and it's
      // "visited" like any other, since that's not purely a work destination.
      if (!h.isWorkTrip) entry.workOnly = false;
      entry.trips.push(`${h.location || country} (${hYear})`);
      statusByCountry.set(mapName, entry);
    }
  }

  // Which of past/current/due buckets a country's trips fall into — a country can
  // be in more than one at once (e.g. visited in a past year AND already visited
  // again this year). See effectiveCategory() below for how multiple buckets
  // resolve to an actual fill.
  const categoriesFor = (entry) => {
    if (!entry) return [];
    const cats = [];
    if (entry.past) cats.push("past");
    if (entry.current) cats.push("current");
    if (entry.due) cats.push("due");
    return cats;
  };

  // A trip that's already happened (or is happening) this year always wins —
  // the country is simply "visited this year", regardless of any past history
  // or further trips still due. Purple is reserved for the one case where
  // nothing has happened yet this year but there's a future trip due to a
  // country already visited in some past year — i.e. genuinely "revisiting".
  const effectiveCategory = (entry) => {
    const cats = categoriesFor(entry);
    if (!cats.length) return null;
    if (entry?.workOnly) return "work";
    if (cats.includes("current")) return "current";
    if (cats.includes("past") && cats.includes("due")) return "returning";
    if (cats.includes("due")) return "due";
    return "past";
  };

  // The polygon geometry never changes, so build the (large) SVG markup once and, on
  // every later render, just re-tag each <path> with its category for this year — far
  // cheaper than re-serializing ~1MB of path data on every render() call.
  let svg = el.countryMap.querySelector(".country-map-svg");
  if (!svg) {
    const pathsMarkup = state.worldMapFeatures
      .map((f) => {
        // Small island nations / microstates can render under a pixel wide, so give
        // them a fixed-size dot at their center — otherwise a visited country like
        // Barbados or Malta is technically colored in but invisible. A few
        // countries (Tuvalu) have no polygon at all in this dataset and are
        // marker-only "phantom" entries.
        const path = f.d ? `<path class="map-country" data-name="${f.name}" d="${f.d}" fill-rule="evenodd"></path>` : "";
        const marker = f.marker
          ? `<circle class="map-country map-country-marker" data-name="${f.name}" data-marker="1" cx="${f.marker.cx.toFixed(2)}" cy="${f.marker.cy.toFixed(2)}" r="${MAP_MARKER_RADIUS}"></circle>`
          : "";
        return path + marker;
      })
      .join("");
    el.countryMap.innerHTML = `
      <div class="country-map-wrap">
        <div class="country-map-summary"></div>
        <div class="country-map-svg-wrap">
          <svg class="country-map-svg" viewBox="0 0 ${WORLD_MAP_W} ${WORLD_MAP_H}" preserveAspectRatio="xMidYMid meet" role="img">
            ${pathsMarkup}
            <g class="map-labels"></g>
          </svg>
          <div class="country-map-tooltip" hidden></div>
          <div class="country-map-zoom-controls">
            <button type="button" class="country-map-zoom-btn" id="map-zoom-in" aria-label="Zoom in">+</button>
            <button type="button" class="country-map-zoom-btn" id="map-zoom-out" aria-label="Zoom out">&minus;</button>
            <button type="button" class="country-map-zoom-btn" id="map-zoom-reset" aria-label="Reset zoom">&#8634;</button>
          </div>
        </div>
        <div class="heatmap-legend country-map-legend"></div>
      </div>
    `;
    svg = el.countryMap.querySelector(".country-map-svg");
    const tip = el.countryMap.querySelector(".country-map-tooltip");
    const wrap = el.countryMap.querySelector(".country-map-svg-wrap");
    const showTip = (e) => {
      const target = e.target.closest(".map-country");
      if (!target) {
        tip.hidden = true;
        return;
      }
      const name = target.dataset.name;
      const summary = target.dataset.summary;
      tip.innerHTML = summary
        ? `<div class="tip-date">${name}</div><div class="tip-row tip-muted">${summary}</div>`
        : `<div class="tip-date">${name}</div>`;
      tip.hidden = false;
      const rect = wrap.getBoundingClientRect();
      const tipW = tip.offsetWidth;
      let left = e.clientX - rect.left + 14;
      if (left + tipW > rect.width) left = e.clientX - rect.left - tipW - 14;
      tip.style.left = `${Math.max(0, left)}px`;
      tip.style.top = `${Math.max(0, e.clientY - rect.top - 8)}px`;
    };

    // Zoom/pan: pan by dragging the SVG's viewBox rather than the page's own
    // scroll/zoom, since the map is embedded inline in a normal page — pinch or
    // scroll-to-zoom on the page itself wouldn't let you see more map detail.
    let zoomView = { x: 0, y: 0, w: WORLD_MAP_W, h: WORLD_MAP_H, scale: 1 };
    const applyZoomView = () => {
      svg.setAttribute("viewBox", `${zoomView.x.toFixed(2)} ${zoomView.y.toFixed(2)} ${zoomView.w.toFixed(2)} ${zoomView.h.toFixed(2)}`);
      wrap.classList.toggle("is-zoomed", zoomView.scale > MAP_ZOOM_MIN);
    };
    const setMapZoom = (scale, clientX, clientY) => {
      scale = Math.min(MAP_ZOOM_MAX, Math.max(MAP_ZOOM_MIN, scale));
      const newW = WORLD_MAP_W / scale;
      const newH = WORLD_MAP_H / scale;
      const rect = svg.getBoundingClientRect();
      const anchorX = clientX ?? rect.left + rect.width / 2;
      const anchorY = clientY ?? rect.top + rect.height / 2;
      // Keep whatever point is under the cursor (or the view's own center, for
      // the +/- buttons) fixed in place while the box grows/shrinks around it.
      const px = zoomView.x + ((anchorX - rect.left) / rect.width) * zoomView.w;
      const py = zoomView.y + ((anchorY - rect.top) / rect.height) * zoomView.h;
      const ratioX = (px - zoomView.x) / zoomView.w;
      const ratioY = (py - zoomView.y) / zoomView.h;
      zoomView.w = newW;
      zoomView.h = newH;
      zoomView.x = Math.min(WORLD_MAP_W - newW, Math.max(0, px - ratioX * newW));
      zoomView.y = Math.min(WORLD_MAP_H - newH, Math.max(0, py - ratioY * newH));
      zoomView.scale = scale;
      applyZoomView();
    };
    const resetMapZoom = () => {
      zoomView = { x: 0, y: 0, w: WORLD_MAP_W, h: WORLD_MAP_H, scale: 1 };
      applyZoomView();
    };

    let dragState = null;
    const DRAG_THRESHOLD_PX = 3;
    // Two-finger pinch (touch devices) — tracked separately from single-
    // pointer drag since both fingers are down at once. Scale comes from
    // how the gap between the two touches changes; pan comes from how
    // their midpoint moves, so a pinch can zoom and pan in the same motion
    // the way a native map app does.
    const activeTouches = new Map();
    let pinchState = null;
    const touchDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    const touchMidpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const startPinch = () => {
      const [a, b] = Array.from(activeTouches.values());
      pinchState = {
        startDist: touchDistance(a, b) || 1,
        startScale: zoomView.scale,
        startMid: touchMidpoint(a, b),
        startViewX: zoomView.x,
        startViewY: zoomView.y,
      };
      tip.hidden = true;
    };
    const movePinch = () => {
      if (!pinchState || activeTouches.size !== 2) return;
      const [a, b] = Array.from(activeTouches.values());
      const dist = touchDistance(a, b) || 1;
      const mid = touchMidpoint(a, b);
      const scale = Math.min(MAP_ZOOM_MAX, Math.max(MAP_ZOOM_MIN, pinchState.startScale * (dist / pinchState.startDist)));
      const newW = WORLD_MAP_W / scale;
      const newH = WORLD_MAP_H / scale;
      const rect = svg.getBoundingClientRect();
      // Anchor on the pinch's starting midpoint against the view as it was
      // at pinch start (not the live, still-mutating zoomView), then apply
      // the midpoint's own on-screen movement as an extra pan - keeps the
      // point between your fingers still while the fingers themselves drift.
      const startW = WORLD_MAP_W / pinchState.startScale;
      const startH = WORLD_MAP_H / pinchState.startScale;
      const ratioX = (pinchState.startMid.x - rect.left) / rect.width;
      const ratioY = (pinchState.startMid.y - rect.top) / rect.height;
      const px = pinchState.startViewX + ratioX * startW;
      const py = pinchState.startViewY + ratioY * startH;
      const dxSvg = ((mid.x - pinchState.startMid.x) / rect.width) * newW;
      const dySvg = ((mid.y - pinchState.startMid.y) / rect.height) * newH;
      zoomView.w = newW;
      zoomView.h = newH;
      zoomView.x = Math.min(WORLD_MAP_W - newW, Math.max(0, px - ratioX * newW - dxSvg));
      zoomView.y = Math.min(WORLD_MAP_H - newH, Math.max(0, py - ratioY * newH - dySvg));
      zoomView.scale = scale;
      applyZoomView();
    };
    const moveDrag = (e) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return false;
      const dxClient = e.clientX - dragState.startClientX;
      const dyClient = e.clientY - dragState.startClientY;
      if (!dragState.moved && Math.hypot(dxClient, dyClient) < DRAG_THRESHOLD_PX) return true;
      dragState.moved = true;
      tip.hidden = true;
      wrap.classList.add("is-dragging");
      const rect = svg.getBoundingClientRect();
      const dxSvg = (dxClient / rect.width) * zoomView.w;
      const dySvg = (dyClient / rect.height) * zoomView.h;
      zoomView.x = Math.min(WORLD_MAP_W - zoomView.w, Math.max(0, dragState.startViewX - dxSvg));
      zoomView.y = Math.min(WORLD_MAP_H - zoomView.h, Math.max(0, dragState.startViewY - dySvg));
      applyZoomView();
      return true;
    };
    const endDrag = (e) => {
      if (!dragState || e.pointerId !== dragState.pointerId) return;
      svg.releasePointerCapture(e.pointerId);
      dragState = null;
      wrap.classList.remove("is-dragging");
    };

    svg.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "touch") {
        activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        svg.setPointerCapture(e.pointerId);
        if (activeTouches.size === 2) {
          // A second finger landing cancels any single-finger drag already
          // in progress from the first one, so the two gestures don't fight.
          dragState = null;
          wrap.classList.remove("is-dragging");
          startPinch();
          return;
        }
        if (activeTouches.size > 2) return;
      }
      if (!pinchState && zoomView.scale > MAP_ZOOM_MIN) {
        dragState = { pointerId: e.pointerId, startClientX: e.clientX, startClientY: e.clientY, startViewX: zoomView.x, startViewY: zoomView.y, moved: false };
        svg.setPointerCapture(e.pointerId);
      }
      showTip(e);
    });
    svg.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch" && activeTouches.has(e.pointerId)) {
        activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (activeTouches.size === 2) {
          movePinch();
          return;
        }
      }
      if (moveDrag(e)) return;
      showTip(e);
    });
    const endTouch = (e) => {
      if (activeTouches.has(e.pointerId)) {
        activeTouches.delete(e.pointerId);
        // Lifting one finger mid-pinch shouldn't stop panning outright - hand
        // off to a single-finger drag from wherever the remaining finger is,
        // so it feels continuous rather than requiring a fresh touch.
        if (pinchState && activeTouches.size === 1) {
          pinchState = null;
          const [[pointerId, pos]] = Array.from(activeTouches.entries());
          if (zoomView.scale > MAP_ZOOM_MIN) {
            dragState = { pointerId, startClientX: pos.x, startClientY: pos.y, startViewX: zoomView.x, startViewY: zoomView.y, moved: false };
          }
        } else if (activeTouches.size < 2) {
          pinchState = null;
        }
      }
      endDrag(e);
    };
    svg.addEventListener("pointerup", endTouch);
    svg.addEventListener("pointercancel", endTouch);
    svg.addEventListener("pointerleave", () => { if (!dragState) tip.hidden = true; });
    svg.addEventListener("wheel", (e) => {
      e.preventDefault();
      setMapZoom(zoomView.scale * (e.deltaY < 0 ? 1.25 : 1 / 1.25), e.clientX, e.clientY);
    }, { passive: false });

    document.getElementById("map-zoom-in")?.addEventListener("click", () => setMapZoom(zoomView.scale * 1.5));
    document.getElementById("map-zoom-out")?.addEventListener("click", () => setMapZoom(zoomView.scale / 1.5));
    document.getElementById("map-zoom-reset")?.addEventListener("click", () => resetMapZoom());
  }

  svg.setAttribute("aria-label", `Map of countries visited up to ${year}`);
  svg.querySelectorAll(".map-country").forEach((node) => {
    const entry = statusByCountry.get(node.dataset.name);
    // Tiny countries render both a <path> and a marker <circle> sharing the same
    // data-name — keep the marker class distinct from the (mutually exclusive)
    // category classes rather than deriving it from the element type each time.
    let cls = node.dataset.marker ? "map-country map-country-marker" : "map-country";
    const effective = effectiveCategory(entry);
    if (effective) cls += ` map-country-${effective}`;
    node.setAttribute("class", cls);
    node.dataset.summary = entry ? entry.trips.join(", ") : "";
  });

  const labelsGroup = svg.querySelector(".map-labels");
  if (labelsGroup) {
    const candidates = state.worldMapFeatures
      .map((f) => ({ ...f, category: effectiveCategory(statusByCountry.get(f.name)) }))
      .filter((f) => f.labelPos && f.category);
    placeMapLabels(labelsGroup, candidates);
  }

  // Tally from the matched countries directly rather than the DOM, since a tiny
  // country contributes two elements (path + marker) to the same count. Also
  // track which colors are actually on the map right now, so the legend only
  // lists entries that apply instead of always showing all of them.
  let visitedCount = 0;
  let visitedThisYearCount = 0;
  let dueCount = 0;
  const categoriesPresent = new Set();
  for (const [mapName, entry] of statusByCountry.entries()) {
    const cats = categoriesFor(entry);
    // Home country - living there isn't "visiting" it, so it's excluded from
    // both visited tallies. Left in for "due", on the off chance a UK entry
    // ever ends up there; there's nothing to exclude it from that means.
    const isHome = normalizeMapCountryName(mapName) === "united kingdom";
    if (!isHome) {
      if (cats.includes("past") || cats.includes("current")) visitedCount += 1;
      if (cats.includes("current")) visitedThisYearCount += 1;
    }
    if (cats.includes("due")) dueCount += 1;
    const effective = effectiveCategory(entry);
    if (effective) categoriesPresent.add(effective);
  }

  const legendEl = el.countryMap.querySelector(".country-map-legend");
  if (legendEl) {
    const LEGEND_ITEMS = [
      { key: "past", cls: "map-legend-past", label: "Visited (past years)" },
      { key: "current", cls: "map-legend-current", label: "Visited this year" },
      { key: "due", cls: "map-legend-due", label: "Due to be visited" },
      { key: "returning", cls: "map-legend-returning", label: "Revisiting this year" },
      { key: "work", cls: "map-legend-work", label: "Work trip only" },
    ];
    legendEl.innerHTML = LEGEND_ITEMS.filter((item) => categoriesPresent.has(item.key))
      .map((item) => `<span><span class="legend-swatch ${item.cls}"></span>${item.label}</span>`)
      .join("");
  }

  const summaryEl = el.countryMap.querySelector(".country-map-summary");
  if (summaryEl) {
    // UK excluded from both visited tallies above (see the loop) since living
    // there isn't "visiting" it - not excluded from "due" here, there's
    // nothing that would put it there in the first place.
    summaryEl.innerHTML = `
      <div class="country-map-stat">
        <span class="country-map-stat-value">${visitedCount}</span>
        <span class="country-map-stat-label">${visitedCount === 1 ? "country" : "countries"} visited</span>
      </div>
      <div class="country-map-stat">
        <span class="country-map-stat-value">${visitedThisYearCount}</span>
        <span class="country-map-stat-label">visited in ${year}</span>
      </div>
      <div class="country-map-stat">
        <span class="country-map-stat-value">${dueCount}</span>
        <span class="country-map-stat-label">due to visit</span>
      </div>
    `;
  }
}

function renderHolidayTodos() {
  if (!el.holidayTodos) return;
  const rowsForYear = holidaysForYear(state.year);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const twoMonthsOut = new Date(today.getFullYear(), today.getMonth() + 2, today.getDate());
  const sixMonthsOut = new Date(today.getFullYear(), today.getMonth() + 6, today.getDate());
  const plannedNotBooked = rowsForYear
    .filter((h) => {
      const status = String(displayStatus(h)).toLowerCase();
      if (status !== "planning") return false;
      const start = parseDate(h.startDate);
      return start >= today && start <= sixMonthsOut;
    })
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

  if (!plannedNotBooked.length) {
    el.holidayTodos.innerHTML = "";
    return;
  }

  const todoMarkup = `<ul class="todo-list">
      ${plannedNotBooked.map((h) => {
        const isUrgent = parseDate(h.startDate) <= twoMonthsOut;
        const urgentMarkup = isUrgent ? ' <span class="todo-urgent-subtitle">Potential Manatee Holiday Chaos!</span>' : "";
        return `<li><strong>${h.location}</strong>: ${formatDayMonth(h.startDate)}${h.startDate === h.endDate ? "" : ` to ${formatDayMonth(h.endDate)}`}${urgentMarkup}</li>`;
      }).join("")}
    </ul>`;

  el.holidayTodos.innerHTML = `
    <div class="holiday-todos">
      <p class="todo-section-title"><strong>To Do</strong> - planned but not booked</p>
      ${todoMarkup}
    </div>
  `;
}

function renderNextBigHolidayHero() {
  if (!el.nextBigHolidayHero) return;
  const nextBigHoliday = getNextBigHoliday();
  if (!nextBigHoliday) {
    el.nextBigHolidayHero.innerHTML = `
      <span class="countdown-label">Next Big Holiday Countdown</span>
      <span class="countdown-value">No upcoming big holiday found</span>
    `;
    return;
  }
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = parseDate(nextBigHoliday.startDate);
  const msPerDay = 1000 * 60 * 60 * 24;
  const daysUntil = Math.round((start - today) / msPerDay);
  const countdownText = daysUntil === 0 ? "Starts today" : `${daysUntil} day${daysUntil === 1 ? "" : "s"} to go`;
  // Deliberately kept inside next-big-holiday-hero rather than the
  // top-right .hub-hide row: that row is display:none when this app runs
  // embedded in the hub ([data-hub] .hub-hide), which would make the
  // button invisible there entirely. This hero card isn't hub-hidden.
  const packLink = `${PACKING_LIST_URL}?holiday=${nextBigHoliday.id}`;
  el.nextBigHolidayHero.innerHTML = `
    <span class="countdown-label">Next Big Holiday Countdown</span>
    <span class="countdown-destination">${nextBigHoliday.location}</span>
    <div class="countdown-value-row">
      <span class="countdown-value">${countdownText}</span>
      <a class="pack-trip-link hero-planit-btn" href="${packLink}">PlanIt</a>
    </div>
  `;
}

function renderHolidayTable() {
  const rowsForYear = holidaysForYear(state.year)
    .filter((h) => !hideCompletedAppliesToYear(state.year) || displayStatus(h) !== "completed");
  if (!rowsForYear.length) {
    el.holidayTable.innerHTML = `<p>No holidays to show for <strong>${state.year}</strong>.</p>`;
    return;
  }

  const grouped = rowsForYear.reduce((acc, h) => {
    const monthKey = parseDate(h.startDate).toLocaleDateString("en-GB", { month: "long" });
    if (!acc[monthKey]) acc[monthKey] = [];
    acc[monthKey].push(h);
    return acc;
  }, {});

  const monthOrder = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December",
  ];

  const rows = monthOrder
    .filter((m) => grouped[m]?.length)
    .map((month) => {
      const monthRows = grouped[month].map((h) => {
      const benDays = Number(h.peopleDays?.Ben || 0);
      const louiseDays = Number(h.peopleDays?.Louise || 0);
      const statusLabel = displayStatus(h);
      const pastClass = statusLabel === "completed" ? "past-trip-row" : "";
      const tripLength = tripLengthDays(h);
      const startDisplay = formatDayMonth(h.startDate);
      const endDisplay = formatDayMonth(h.endDate);
      const isSingleDayTrip = h.startDate === h.endDate;
      const daysOffWork = Number(h.daysOffWork || 0);
      const bankHolidayNames = daysOffWork === 0 ? bankHolidayNamesInRange(h.startDate, h.endDate) : [];
      const lengthLabel = `${tripLength} day${tripLength === 1 ? "" : "s"}`;
      const durationMeta = bankHolidayNames.length
        ? `${lengthLabel}, ${bankHolidayNames.join(", ")}`
        : lengthLabel;
      const mobileDateMarkup = isSingleDayTrip
        ? `<span>${startDisplay}</span><span>(${durationMeta})</span>`
        : `<span>${startDisplay}</span><span>to</span><span>${endDisplay}</span><span>(${durationMeta})</span>`;
      const showIndividualPeopleDays = benDays !== louiseDays;
      const packLink = `${PACKING_LIST_URL}?holiday=${h.id}`;

      return `
      <tr class="${pastClass}">
        <td>${h.location}</td>
        <td><span class="tag status-${statusLabel}">${statusLabel}</span>${h.isWorkTrip ? ` <span class="tag tag-work">work</span>` : ""}</td>
        <td>${(h.countries && h.countries.length ? h.countries : [h.country]).filter(Boolean).join(", ") || "-"}</td>
        <td>${startDisplay}</td>
        <td>${endDisplay}</td>
        <td>${tripLength}</td>
        <td>${daysOffWork}</td>
        <td>${benDays || "-"}</td>
        <td>${louiseDays || "-"}</td>
        <td>
          <span class="table-actions">
            <button type="button" class="edit-trip" data-id="${h.id}">Edit</button>
            <a class="pack-trip-link" href="${packLink}">PlanIt</a>
          </span>
        </td>
      </tr>
      <tr class="trip-row-mobile ${pastClass}">
        <td colspan="10">
          <div class="trip-mobile-card">
            <div class="trip-mobile-row trip-mobile-title">
              <strong>${h.location}</strong>
              <span class="trip-mobile-actions-inline">
                <span class="tag trip-mobile-status-tag status-${statusLabel}">${statusLabel}</span>
                ${h.isWorkTrip ? `<span class="tag trip-mobile-status-tag tag-work">work</span>` : ""}
                <button type="button" class="edit-trip trip-mobile-edit" data-id="${h.id}">Edit</button>
                <a class="pack-trip-link trip-mobile-edit" href="${packLink}">PlanIt</a>
              </span>
            </div>
            <div class="trip-mobile-row trip-mobile-dates">
              ${mobileDateMarkup}
            </div>
            ${showIndividualPeopleDays ? "" : `<div class="trip-mobile-row trip-mobile-meta"><span>Days off: <strong>${h.daysOffWork}</strong></span></div>`}
            <div class="trip-mobile-row trip-mobile-people">
              ${showIndividualPeopleDays ? `<span>Ben: <strong>${benDays || "-"}</strong></span><span>Louise: <strong>${louiseDays || "-"}</strong></span>` : ""}
            </div>
          </div>
        </td>
      </tr>`;
      }).join("");

      return `
      <tr class="month-row">
        <td colspan="10"><strong>${month}</strong></td>
      </tr>
      ${monthRows}`;
    })
    .join("");

  el.holidayTable.innerHTML = `
    <p class="showing-holidays-for">Showing holidays for <strong>${state.year}</strong></p>
    <table>
      <thead>
        <tr>
          <th>Trip</th>
          <th>Status</th>
          <th>Country</th>
          <th>Start</th>
          <th>End</th>
          <th>Trip Length</th>
          <th>Days Off Work</th>
          <th>Ben</th>
          <th>Louise</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function buildHolidayDayIndex(year) {
  const idx = new Map();
  for (const h of state.holidays) {
    if (hideCompletedAppliesToYear(year) && displayStatus(h) === "completed") continue;
    const start = parseDate(h.startDate);
    const end = parseDate(h.endDate);
    if (start.getFullYear() !== year && end.getFullYear() !== year) continue;

    for (const d of dateRange(start, end)) {
      if (d.getFullYear() !== year) continue;
      const iso = formatDate(d);
      if (!idx.has(iso)) idx.set(iso, []);
      idx.get(iso).push({
        id: h.id,
        location: h.location,
        isStart: iso === h.startDate,
        isEnd: iso === h.endDate,
      });
    }
  }
  return idx;
}

function renderCalendar() {
  const year = state.year;
  if (el.plannerYear) el.plannerYear.textContent = String(year);
  if (!el.calendarGrid) return;
  el.calendarGrid.innerHTML = "";
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const bankSet = getBankHolidaySet(year);
  const holidayIdx = buildHolidayDayIndex(year);

  for (let month = 0; month < 12; month++) {
    if (hideCompletedAppliesToYear(year)) {
      const monthEnd = new Date(year, month + 1, 0);
      if (monthEnd < today) continue;
    }

    const frag = el.monthTemplate.content.cloneNode(true);
    frag.querySelector("h4").textContent = monthName(month);
    const daysGrid = frag.querySelector(".days-grid");

    const first = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    let weekday = first.getDay();
    weekday = weekday === 0 ? 7 : weekday;

    const tripLabelAnchors = new Map();
    const tripBestRun = new Map();
    const visualRowForDay = (d) => Math.floor((weekday - 1 + (d - 1)) / 7);
    for (let d = 1; d <= daysInMonth; ) {
      const iso = formatDate(new Date(year, month, d));
      const segs = holidayIdx.get(iso) || [];
      const tripId = segs[0]?.id || null;
      if (!tripId) {
        d += 1;
        continue;
      }
      const row = visualRowForDay(d);
      const runStart = d;
      let runEnd = d;
      while (runEnd + 1 <= daysInMonth) {
        const nextDay = runEnd + 1;
        if (visualRowForDay(nextDay) !== row) break;
        const nextIso = formatDate(new Date(year, month, nextDay));
        const nextSegs = holidayIdx.get(nextIso) || [];
        if (!nextSegs.some((s) => s.id === tripId)) break;
        runEnd = nextDay;
      }
      const runLen = runEnd - runStart + 1;
      const best = tripBestRun.get(tripId);
      if (!best || runLen > best.runLen) {
        const anchorDay = runLen >= 3 ? runStart + 1 : runStart;
        tripBestRun.set(tripId, { day: anchorDay, runLen: runEnd - anchorDay + 1 });
      }
      d = runEnd + 1;
    }
    for (const [tripId, info] of tripBestRun.entries()) {
      tripLabelAnchors.set(`${tripId}:${info.day}`, info.runLen);
    }

    for (let i = 1; i < weekday; i++) {
      const empty = document.createElement("div");
      empty.className = "day empty";
      daysGrid.appendChild(empty);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const date = new Date(year, month, day);
      const iso = formatDate(date);
      const node = document.createElement("div");
      node.className = "day";

      const hasBank = bankSet.has(iso);
      const hasHoliday = holidayIdx.has(iso);

      if (hasBank) node.classList.add("bank");
      if (hasHoliday) node.classList.add("holiday");

      let tripMarkup = "";
      if (hasHoliday) {
        const segment = holidayIdx.get(iso)[0];
        const holiday = state.holidays.find((h) => String(h.id) === String(segment.id));
        const statusLabel = holiday ? displayStatus(holiday) : "planning";
        node.classList.add(`day-status-${statusLabel}`);
        if (holiday?.isWorkTrip) node.classList.add("work-trip");
        const prevIso = formatDate(addDays(date, -1));
        const nextIso = formatDate(addDays(date, 1));
        const prevSegments = holidayIdx.get(prevIso) || [];
        const nextSegments = holidayIdx.get(nextIso) || [];
        const hasPrevSameTrip = prevSegments.some((s) => s.id === segment.id);
        const hasNextSameTrip = nextSegments.some((s) => s.id === segment.id);
        let classes = "trip-pill";
        classes += ` status-${statusLabel}`;
        if (statusLabel === "completed") classes += " completed";
        if (holiday?.isWorkTrip) classes += " work-trip";
        if (!hasPrevSameTrip) classes += " start";
        if (!hasNextSameTrip) classes += " end";
        const labelSpan = tripLabelAnchors.get(`${segment.id}:${day}`);
        if (labelSpan) {
          node.classList.add("has-trip-label");
          const fullName = String(segment.location || "").replace(/"/g, "&quot;");
          tripMarkup = `<span class="${classes}" style="--trip-span:${labelSpan}" title="${fullName}" aria-label="${fullName}" tabindex="0">${segment.location}</span>`;
        }
      }

      node.innerHTML = `<span class="num">${day}</span>${tripMarkup}`;
      if (isWeekend(date)) node.style.opacity = "0.9";
      daysGrid.appendChild(node);
    }

    el.calendarGrid.appendChild(frag);
  }
}

function render() {
  if (el.hideCompleted) {
    const isPast = state.year < new Date().getFullYear();
    el.hideCompleted.parentElement.style.display = isPast ? "none" : "";
    el.hideCompleted.checked = state.hideCompleted;
  }
  renderYearSelect();
  renderNextBigHolidayHero();
  renderPeopleSummary();
  renderHolidayHeatmap();
  renderHolidayBurndown();
  renderHolidayTodos();
  renderCountryMap();
  renderHolidayTable();
  renderCalendar();
}

function renderYearSelect() {
  if (!el.yearSelect) return;
  const years = [];
  for (let year = YEAR_MIN; year <= YEAR_MAX; year += 1) years.push(year);
  el.yearSelect.innerHTML = years
    .map((year) => `<option value="${year}" ${year === state.year ? "selected" : ""}>${year}</option>`)
    .join("");
  el.yearSelect.value = String(state.year);
  if (el.yearPrev) el.yearPrev.disabled = state.year <= YEAR_MIN;
  if (el.yearNext) el.yearNext.disabled = state.year >= YEAR_MAX;
}

function toggleView(view) {
  if (!el.tableView || !el.calendarView || !el.tableTab || !el.calendarTab) return;
  state.view = view;
  const table = view === "table";
  el.tableView.classList.toggle("hidden", !table);
  el.calendarView.classList.toggle("hidden", table);
  el.tableTab.classList.toggle("active", table);
  el.calendarTab.classList.toggle("active", !table);
  el.tableTab.setAttribute("aria-selected", table ? "true" : "false");
  el.calendarTab.setAttribute("aria-selected", table ? "false" : "true");
}

function openAllowanceModal() {
  if (!el.allowanceModal) return;
  syncAllowanceEditorFromSelection();
  el.allowanceModal.classList.remove("hidden");
}

function closeAllowanceModal() {
  if (!el.allowanceModal) return;
  el.allowanceModal.classList.add("hidden");
}

// The add-holiday modal's heading and submit button read "Add Holiday" by
// default, but call this a "Trip" instead once it's flagged as a work trip -
// it's no longer annual leave, so "Holiday" would be misleading.
function syncAddHolidayFormLabels() {
  const isWorkTrip = Boolean(el.holidayForm?.elements.workTrip?.checked);
  const label = isWorkTrip ? "Add Trip" : "Add Holiday";
  if (el.holidayHeading) el.holidayHeading.textContent = label;
  if (el.holidayFormSubmit) el.holidayFormSubmit.textContent = label;
  if (el.peopleLabelText) el.peopleLabelText.textContent = isWorkTrip ? "Who is taking this trip?" : "Who is taking this holiday?";
}

function syncEditPeopleLabel() {
  const isWorkTrip = Boolean(el.editHolidayForm?.elements.workTrip?.checked);
  if (el.editPeopleLabelText) el.editPeopleLabelText.textContent = isWorkTrip ? "Who is taking this trip?" : "Who is taking this holiday?";
}

function openAddHolidayModal() {
  if (!el.addHolidayModal) return;
  if (el.holidayForm) {
    el.holidayForm.dataset.endDateManual = "false";
    el.holidayForm.dataset.countryManual = "false";
    el.holidayForm.dataset.statusManual = "false";
    addExtraCountries = [];
    renderCountryChips(el.addCountriesChips, addExtraCountries);
    if (el.addCountriesInput) el.addCountriesInput.value = "";
    // Default the trip dates into whichever year is currently selected — today's
    // date if that's the current year (the common case), otherwise the middle of
    // the selected year, so a trip added while browsing 2024 doesn't silently
    // default to blank (or worse, today's real-world date).
    const currentYear = new Date().getFullYear();
    const defaultIso = state.year === currentYear ? todayIsoLocal() : `${state.year}-07-01`;
    if (el.holidayForm.elements.startDate) el.holidayForm.elements.startDate.value = defaultIso;
    if (el.holidayForm.elements.endDate) el.holidayForm.elements.endDate.value = defaultIso;
    const startHalf = el.holidayForm.elements.startHalf?.value || "am";
    const endHalf = el.holidayForm.elements.endHalf?.value || "pm";
    if (el.holidayForm.elements.tripLength) {
      el.holidayForm.elements.tripLength.value = String(calcTripLength(defaultIso, defaultIso, startHalf, endHalf));
    }
    if (el.holidayForm.elements.daysOffWork) {
      el.holidayForm.elements.daysOffWork.value = String(businessDaysOffWork(defaultIso, defaultIso, startHalf, endHalf));
    }
    setHolidayFormStatusDefault();
    syncAddHolidayFormLabels();
  }
  el.addHolidayModal.classList.remove("hidden");
}

function closeAddHolidayModal() {
  if (!el.addHolidayModal) return;
  if (el.holidayForm && typeof el.holidayForm.reset === "function") {
    el.holidayForm.reset();
    el.holidayForm.dataset.endDateManual = "false";
    el.holidayForm.dataset.countryManual = "false";
    el.holidayForm.dataset.statusManual = "false";
    if (el.holidayForm.elements.tripLength) el.holidayForm.elements.tripLength.value = "";
    if (el.holidayForm.elements.daysOffWork) el.holidayForm.elements.daysOffWork.value = "";
    if (el.addCountry) el.addCountry.value = "United Kingdom";
  }
  if (el.holidayAllowanceWarning) {
    el.holidayAllowanceWarning.textContent = "";
    el.holidayAllowanceWarning.classList.add("hidden");
  }
  el.addHolidayModal.classList.add("hidden");
}

function openPeopleModal() {
  if (!el.peopleModal) return;
  renderPeopleList();
  el.peopleModal.classList.remove("hidden");
}

function closePeopleModal() {
  if (!el.peopleModal) return;
  el.peopleModal.classList.add("hidden");
}

function escapeHtml(value) {
  return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

// GET-only, so a raw fetch rather than pack.js's full apiRequest (which also
// handles writes) - same session token, same Accept-Profile override.
async function fetchPackingCatalog() {
  if (!db) return [];
  const { data } = await db.auth.getSession();
  const token = data?.session?.access_token || SUPABASE_ANON_KEY;
  const qs = new URLSearchParams({
    select: "name,category",
    household_id: `eq.${PACKING_HOUSEHOLD_ID}`,
    deleted_at: "is.null",
    order: "category.asc,sort_order.asc,name.asc",
  }).toString();
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/standard_items?${qs}`, {
      headers: {
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`,
        "Accept-Profile": PACKING_LIST_SCHEMA,
      },
    });
    if (!res.ok) return [];
    return await res.json();
  } catch (_) {
    return [];
  }
}

// x-apple-reminderkit:// (tried first) is an undocumented private scheme -
// on current iOS it just opens Reminders without creating anything, which is
// exactly the "switches over but doesn't add it" symptom. Shortcuts is
// Apple's own, documented way to automate adding a reminder from a URL, so
// that's what this actually uses - it just needs a one-time Shortcut set up
// on the device first (see PACKING_REMINDER_SHORTCUT_NAME below + the modal
// copy), since there's no equivalent "just works" scheme Apple supports.
const PACKING_REMINDER_SHORTCUT_NAME = "Add Packing Reminder";

// One combined run rather than one per item: the shortcut's input only
// carries a single string, so the selected names go in newline-separated
// and the shortcut splits that back into a list before handing it to "Add
// New Reminders" - which, given a list, creates one reminder per entry.
function packingReminderUrl(names) {
  const params = new URLSearchParams({ name: PACKING_REMINDER_SHORTCUT_NAME, input: "text", text: names.join("\n") });
  return `shortcuts://run-shortcut?${params.toString()}`;
}

function renderPackingCatalog(items) {
  if (!el.packingCatalogList) return;
  if (!items.length) {
    el.packingCatalogList.innerHTML = `<p>No packing items saved yet.</p>`;
    return;
  }
  const byCategory = new Map();
  for (const item of items) {
    const cat = item.category || "Other";
    if (!byCategory.has(cat)) byCategory.set(cat, []);
    byCategory.get(cat).push(item);
  }
  const orderedCats = [
    ...PACKING_CATEGORY_ORDER.filter((c) => byCategory.has(c)),
    ...Array.from(byCategory.keys()).filter((c) => !PACKING_CATEGORY_ORDER.includes(c)),
  ];
  const groupsMarkup = orderedCats
    .map((cat) => {
      const rows = byCategory
        .get(cat)
        .map(
          (item) => `
        <label class="packing-catalog-item">
          <input type="checkbox" class="packing-catalog-check" value="${escapeHtml(item.name)}" />
          <span>${escapeHtml(item.name)}</span>
        </label>`
        )
        .join("");
      return `<div class="packing-catalog-group"><h4>${escapeHtml(cat)}</h4>${rows}</div>`;
    })
    .join("");
  el.packingCatalogList.innerHTML = `
    <div class="packing-catalog-actions">
      <button type="button" id="packing-catalog-make-reminders">Create Reminders for Selected</button>
      <div id="packing-catalog-reminder-links"></div>
    </div>
    ${groupsMarkup}
  `;
}

async function openPackingCatalogModal() {
  if (!el.packingCatalogModal) return;
  el.packingCatalogModal.classList.remove("hidden");
  if (el.packingCatalogList) el.packingCatalogList.innerHTML = `<p>Loading items…</p>`;
  const items = await fetchPackingCatalog();
  renderPackingCatalog(items);
}

function closePackingCatalogModal() {
  if (!el.packingCatalogModal) return;
  el.packingCatalogModal.classList.add("hidden");
}

function renderBankHolidayList() {
  if (!el.bankHolidayList) return;
  const rows = state.bankHolidays
    .filter((h) => h.holidayYear === state.year)
    .sort((a, b) => a.holidayDate.localeCompare(b.holidayDate))
    .map((h) => `
      <tr>
        <td>${formatDayMonth(h.holidayDate)}</td>
        <td>${h.name}</td>
        <td><button type="button" class="delete-bank-holiday" data-id="${h.id}">Delete</button></td>
      </tr>`)
    .join("");

  if (!rows) {
    el.bankHolidayList.innerHTML = `<p>No custom bank holidays set for ${state.year}. UK defaults will be used.</p>`;
    return;
  }

  el.bankHolidayList.innerHTML = `
    <table>
      <thead><tr><th>Date</th><th>Name</th><th>Action</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function openBankHolidaysModal() {
  if (!el.bankHolidaysModal) return;
  renderBankHolidayList();
  el.bankHolidaysModal.classList.remove("hidden");
}

function closeBankHolidaysModal() {
  if (!el.bankHolidaysModal) return;
  el.bankHolidaysModal.classList.add("hidden");
}

async function addBankHoliday(name, holidayDate) {
  const payload = {
    holiday_year: state.year,
    holiday_date: holidayDate,
    name,
  };
  const { error } = await db.from("bank_holidays").upsert(payload, { onConflict: "holiday_year,holiday_date" });
  if (error) throw error;
}

async function deleteBankHoliday(id) {
  const { error } = await db.from("bank_holidays").delete().eq("id", id);
  if (error) throw error;
}

async function addPersonDirectory(name) {
  const { error } = await db.from("people").insert({ name });
  if (error) throw error;
}

async function removePersonDirectory(name) {
  const [delPeople, delAllowances] = await Promise.all([
    db.from("people").delete().eq("name", name),
    db.from("people_allowance").delete().eq("name", name),
  ]);
  if (delPeople.error) throw delPeople.error;
  if (delAllowances.error && String(delAllowances.error.code) !== "42P01") throw delAllowances.error;
}

async function upsertPerson(name, standard, additional) {
  const payload = { standard_days: standard, additional_days: additional };
  let existingRes = await db
    .from("people_allowance")
    .select("id,name")
    .eq("name", name)
    .eq("allowance_year", state.year)
    .maybeSingle();

  if (existingRes.error && (String(existingRes.error.code) === "PGRST204" || String(existingRes.error.code) === "42703")) {
    existingRes = await db
      .from("people_allowance")
      .select("id,name")
      .eq("name", name)
      .maybeSingle();
  }

  if (existingRes.error) throw existingRes.error;

  if (existingRes.data?.id) {
    const { error } = await db.from("people_allowance").update(payload).eq("id", existingRes.data.id);
    if (error) throw error;
    return;
  }

  let insertRes = await db.from("people_allowance").insert({ name, allowance_year: state.year, ...payload });
  if (insertRes.error && (String(insertRes.error.code) === "PGRST204" || String(insertRes.error.code) === "42703")) {
    insertRes = await db.from("people_allowance").insert({ name, ...payload });
  }
  if (insertRes.error) throw insertRes.error;
}

async function setYear(year) {
  const nextYear = Number(year);
  if (!Number.isInteger(nextYear) || nextYear === state.year) return;
  state.year = nextYear;
  writeSelectedYearPref(nextYear);
  await loadData();
  render();
}

async function addHoliday(payload) {
  const { error } = await db.from("holidays").insert(payload);
  if (!error) return;
  if (String(error.code) === "PGRST204" || String(error.code) === "42703") {
    const fallbackPayload = { ...payload };
    delete fallbackPayload.status;
    delete fallbackPayload.country;
    delete fallbackPayload.countries;
    delete fallbackPayload.days_off_work;
    delete fallbackPayload.start_half;
    delete fallbackPayload.end_half;
    delete fallbackPayload.is_work_trip;
    const retry = await db.from("holidays").insert(fallbackPayload);
    if (retry.error) throw retry.error;
    return;
  }
  throw error;
}

async function updateHoliday(id, payload) {
  const { error } = await db.from("holidays").update(payload).eq("id", id);
  if (!error) return;
  if (String(error.code) === "PGRST204" || String(error.code) === "42703") {
    const fallbackPayload = { ...payload };
    delete fallbackPayload.status;
    delete fallbackPayload.country;
    delete fallbackPayload.countries;
    delete fallbackPayload.days_off_work;
    delete fallbackPayload.start_half;
    delete fallbackPayload.end_half;
    delete fallbackPayload.is_work_trip;
    const retry = await db.from("holidays").update(fallbackPayload).eq("id", id);
    if (retry.error) throw retry.error;
    return;
  }
  throw error;
}

async function deleteHoliday(id) {
  const { error } = await db.from("holidays").delete().eq("id", id);
  if (error) throw error;
}

function openEditHolidayModal(holidayId) {
  const holiday = state.holidays.find((h) => String(h.id) === String(holidayId));
  if (!holiday || !el.editHolidayForm || !el.editModal) return;
  el.editHolidayForm.elements.holidayId.value = String(holiday.id);
  el.editHolidayForm.elements.location.value = holiday.location;
  populateCountrySelect(el.editCountry, holiday.country || "United Kingdom");
  // Chips show everything beyond the primary country - countries[0] (or
  // country, for a not-yet-backfilled row) is already represented by the
  // select above.
  const primaryCountry = holiday.country || "United Kingdom";
  editExtraCountries = (holiday.countries || []).filter((c) => c !== primaryCountry);
  renderCountryChips(el.editCountriesChips, editExtraCountries);
  if (el.editCountriesInput) el.editCountriesInput.value = "";
  el.editHolidayForm.elements.startDate.value = holiday.startDate;
  el.editHolidayForm.elements.startHalf.value = holiday.startHalf || "am";
  el.editHolidayForm.elements.endDate.value = holiday.endDate;
  el.editHolidayForm.elements.endHalf.value = holiday.endHalf || "pm";
  if (el.editHolidayForm.elements.workTrip) el.editHolidayForm.elements.workTrip.checked = Boolean(holiday.isWorkTrip);
  syncEditPeopleLabel();
  el.editHolidayForm.elements.tripLength.value = String(tripLengthDays(holiday));
  el.editHolidayForm.elements.daysOffWork.value = String(holiday.daysOffWork);
  const editStatus = String(holiday.status || "").toLowerCase() === "ideation" ? "planning" : holiday.status;
  el.editHolidayForm.elements.status.value = HOLIDAY_STATUSES.includes(editStatus) ? editStatus : "planning";
  el.editHolidayForm.dataset.endDateManual = "true";
  const selectedPeople = Object.entries(holiday.peopleDays || {})
    .filter(([, days]) => Number(days) > 0)
    .map(([name]) => name);
  renderPeopleCheckboxes(selectedPeople.length ? selectedPeople : state.peopleNames);
  el.editModal.classList.remove("hidden");
}

function closeEditHolidayModal() {
  if (!el.editModal) return;
  el.editModal.classList.add("hidden");
}

if (el.personForm) el.personForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!db) return;
  const formEl = e.currentTarget;

  const data = new FormData(formEl);
  const name = String(data.get("name") || "").trim();
  const standard = Number(data.get("standard"));
  const additional = Number(data.get("additional"));
  if (!name) return;

  try {
    await upsertPerson(name, standard, additional);
    await loadData();
    render();
    if (el.allowancePerson) el.allowancePerson.value = name;
    syncAllowanceEditorFromSelection();
    setStatusMessage(`Saved allowance for ${name}.`);
  } catch (err) {
    const reason = err?.message || "Unknown error";
    setStatusMessage(`Could not save person in Supabase: ${reason}`, true);
    console.error("Save person error:", err);
  }
});

if (el.allowancePerson) {
  el.allowancePerson.addEventListener("change", () => {
    syncAllowanceEditorFromSelection();
  });
}

if (el.holidayForm) el.holidayForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!db) return;
  const formEl = e.currentTarget;

  const data = new FormData(formEl);
  const location = String(data.get("location") || "").trim();
  const country = String(data.get("country") || "").trim();
  const startDate = String(data.get("startDate") || "");
  const startHalf = String(data.get("startHalf") || "am");
  let endDate = String(data.get("endDate") || "");
  const endHalf = String(data.get("endHalf") || "pm");
  const status = String(data.get("status") || "planning").toLowerCase();
  const isWorkTrip = Boolean(formEl.elements.workTrip?.checked);

  const selected = Array.from(formEl.querySelectorAll('input[name="person"]:checked')).map((n) => n.value);

  if (!location || !startDate || !selected.length) {
    setStatusMessage("Add location, start date, and select at least one person.", true);
    return;
  }

  if (!endDate) {
    setStatusMessage("Add an end date.", true);
    return;
  }
  const tripLength = calcTripLength(startDate, endDate, startHalf, endHalf);
  // A work trip doesn't use annual leave, so it's never "days off work" -
  // the trip's own length still drives peopleDays, so who went and the
  // intensity chart's work-trip bucket keep working.
  const daysOffWork = isWorkTrip ? 0 : businessDaysOffWork(startDate, endDate, startHalf, endHalf);
  if (tripLength <= 0) {
    setStatusMessage("Invalid half-day selection for this date range.", true);
    return;
  }

  const peopleDays = {};
  for (const name of selected) peopleDays[name] = Number((isWorkTrip ? tripLength : daysOffWork).toFixed(2));
  const safeStatus = HOLIDAY_STATUSES.includes(status) ? status : "planning";
  // Primary country first, so countries[0] always matches the single
  // `country` column pack.js still reads directly.
  const countries = [country, ...addExtraCountries].filter(Boolean);

  try {
    await addHoliday({
      location,
      country,
      countries,
      start_date: startDate,
      start_half: startHalf,
      end_date: endDate,
      end_half: endHalf,
      days: tripLength,
      days_off_work: daysOffWork,
      status: safeStatus,
      people_days: peopleDays,
      is_work_trip: isWorkTrip,
    });
    await reloadHolidaysForYear(new Date(startDate).getFullYear());
    render();
    if (formEl && typeof formEl.reset === "function") formEl.reset();
    addExtraCountries = [];
    renderCountryChips(el.addCountriesChips, addExtraCountries);
    formEl.dataset.endDateManual = "false";
    formEl.dataset.countryManual = "false";
    formEl.dataset.statusManual = "false";
    closeAddHolidayModal();
    setStatusMessage(`Saved holiday: ${location}.`);
  } catch (err) {
    const reason = err?.message || "Unknown error";
    setStatusMessage(`Could not save holiday in Supabase: ${reason}`, true);
    console.error("Save holiday error:", err);
  }
});

if (el.holidayTable) el.holidayTable.addEventListener("click", (e) => {
  const btn = e.target.closest("button.edit-trip");
  if (!btn) return;
  openEditHolidayModal(btn.dataset.id);
});

if (el.editCancel) el.editCancel.addEventListener("click", () => closeEditHolidayModal());
if (el.openPeople) el.openPeople.addEventListener("click", () => openPeopleModal());
if (el.openAddHoliday) el.openAddHoliday.addEventListener("click", () => openAddHolidayModal());
if (el.peopleCancel) el.peopleCancel.addEventListener("click", () => closePeopleModal());
if (el.openPackingCatalog) el.openPackingCatalog.addEventListener("click", () => openPackingCatalogModal());
if (el.packingCatalogCancel) el.packingCatalogCancel.addEventListener("click", () => closePackingCatalogModal());
if (el.packingCatalogList) el.packingCatalogList.addEventListener("click", (e) => {
  if (!e.target.closest("#packing-catalog-make-reminders")) return;
  const checked = Array.from(el.packingCatalogList.querySelectorAll(".packing-catalog-check:checked")).map((n) => n.value);
  const linksEl = document.getElementById("packing-catalog-reminder-links");
  if (!linksEl) return;
  if (!checked.length) {
    linksEl.innerHTML = `<p class="packing-catalog-hint">Tick at least one item first.</p>`;
    return;
  }
  // target="_top" so the shortcuts:// scheme navigates the real top-level
  // page rather than this app's own iframe when it's running embedded in
  // the hub - a sub-frame navigating to a non-http(s) scheme is what was
  // silently failing there.
  const itemWord = checked.length === 1 ? "item" : "items";
  linksEl.innerHTML = `
    <p class="packing-catalog-hint">One tap adds all ${checked.length} ${itemWord}:</p>
    <a class="packing-reminder-link" target="_top" href="${packingReminderUrl(checked)}">+ Add ${checked.length} ${itemWord} to Reminders</a>`;
});
if (el.openAllowance) el.openAllowance.addEventListener("click", () => openAllowanceModal());
if (el.allowanceCancel) el.allowanceCancel.addEventListener("click", () => closeAllowanceModal());
if (el.addHolidayCancel) el.addHolidayCancel.addEventListener("click", () => closeAddHolidayModal());
if (el.openBankHolidays) el.openBankHolidays.addEventListener("click", () => openBankHolidaysModal());
if (el.bankHolidaysCancel) el.bankHolidaysCancel.addEventListener("click", () => closeBankHolidaysModal());

if (el.bankHolidayForm) el.bankHolidayForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!db) return;
  const data = new FormData(e.currentTarget);
  const name = String(data.get("name") || "").trim();
  const holidayDate = String(data.get("holidayDate") || "");
  if (!name || !holidayDate) return;
  try {
    await addBankHoliday(name, holidayDate);
    await loadData();
    render();
    renderBankHolidayList();
    e.currentTarget.reset();
    setStatusMessage(`Saved bank holiday: ${name}.`);
  } catch (err) {
    const reason = err?.message || "Unknown error";
    setStatusMessage(`Could not save bank holiday: ${reason}`, true);
  }
});

if (el.bankHolidayList) el.bankHolidayList.addEventListener("click", async (e) => {
  const btn = e.target.closest("button.delete-bank-holiday");
  if (!btn || !db) return;
  try {
    await deleteBankHoliday(Number(btn.dataset.id));
    await loadData();
    render();
    renderBankHolidayList();
    setStatusMessage("Deleted bank holiday.");
  } catch (err) {
    const reason = err?.message || "Unknown error";
    setStatusMessage(`Could not delete bank holiday: ${reason}`, true);
  }
});

if (el.peopleForm) el.peopleForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!db) return;
  const data = new FormData(e.currentTarget);
  const name = String(data.get("name") || "").trim();
  if (!name) return;
  try {
    await addPersonDirectory(name);
    await loadData();
    render();
    renderPeopleList();
    e.currentTarget.reset();
    setStatusMessage(`Added person: ${name}.`);
  } catch (err) {
    const reason = err?.message || "Unknown error";
    setStatusMessage(`Could not add person: ${reason}`, true);
  }
});

if (el.peopleList) el.peopleList.addEventListener("click", async (e) => {
  const btn = e.target.closest("button.remove-person");
  if (!btn || !db) return;
  const name = btn.dataset.name;
  try {
    await removePersonDirectory(name);
    await loadData();
    render();
    renderPeopleList();
    setStatusMessage(`Removed person: ${name}.`);
  } catch (err) {
    const reason = err?.message || "Unknown error";
    setStatusMessage(`Could not remove person: ${reason}`, true);
  }
});

if (el.holidayForm) {
  el.holidayForm.dataset.endDateManual = "false";
  el.holidayForm.dataset.countryManual = "false";
  el.holidayForm.dataset.statusManual = "false";
  const syncAddForm = () => {
    const start = el.holidayForm.elements.startDate.value;
    const end = el.holidayForm.elements.endDate.value;
    const startHalf = el.holidayForm.elements.startHalf.value || "am";
    const endHalf = el.holidayForm.elements.endHalf.value || "pm";
    if (!start) return;

    const isWorkTrip = Boolean(el.holidayForm.elements.workTrip?.checked);
    if (start && end) {
      el.holidayForm.elements.tripLength.value = String(calcTripLength(start, end, startHalf, endHalf));
      el.holidayForm.elements.daysOffWork.value = isWorkTrip ? "0" : String(businessDaysOffWork(start, end, startHalf, endHalf));
    } else {
      el.holidayForm.elements.tripLength.value = "";
      el.holidayForm.elements.daysOffWork.value = "";
    }
    updateHolidayAllowanceWarning();
  };
  el.holidayForm.elements.startDate.addEventListener("change", () => {
    const endManual = el.holidayForm.dataset.endDateManual === "true";
    if (!endManual && el.holidayForm.elements.startDate.value) {
      el.holidayForm.elements.endDate.value = el.holidayForm.elements.startDate.value;
    }
    syncAddForm();
  });
  el.holidayForm.elements.endDate.addEventListener("change", () => {
    const end = el.holidayForm.elements.endDate.value;
    el.holidayForm.dataset.endDateManual = end ? "true" : "false";
    syncAddForm();
    setHolidayFormStatusDefault();
  });
  if (el.holidayForm.elements.status) {
    for (const node of el.holidayForm.querySelectorAll('input[name="status"]')) {
      node.addEventListener("change", () => {
        el.holidayForm.dataset.statusManual = "true";
      });
    }
  }
  if (el.holidayForm.elements.country) {
    el.holidayForm.elements.country.addEventListener("change", () => {
      el.holidayForm.dataset.countryManual = "true";
      // Drop a chip if it now duplicates whatever the primary select just
      // became, so the same country can't appear both as primary and extra.
      addExtraCountries = removeExtraCountry(addExtraCountries, el.addCountriesChips, el.holidayForm.elements.country.value);
    });
  }
  if (el.addCountriesAddBtn && el.addCountriesInput) {
    el.addCountriesAddBtn.addEventListener("click", () => {
      addExtraCountries = addExtraCountry(addExtraCountries, el.addCountriesChips, el.addCountry, el.addCountriesInput.value);
      el.addCountriesInput.value = "";
      el.addCountriesInput.focus();
    });
    el.addCountriesInput.addEventListener("keydown", (evt) => {
      if (evt.key !== "Enter") return;
      evt.preventDefault();
      el.addCountriesAddBtn.click();
    });
  }
  if (el.addCountriesChips) {
    el.addCountriesChips.addEventListener("click", (evt) => {
      const btn = evt.target.closest(".chip-remove");
      if (!btn) return;
      addExtraCountries = removeExtraCountry(addExtraCountries, el.addCountriesChips, btn.dataset.country);
    });
  }
  if (el.editCountriesAddBtn && el.editCountriesInput) {
    el.editCountriesAddBtn.addEventListener("click", () => {
      editExtraCountries = addExtraCountry(editExtraCountries, el.editCountriesChips, el.editCountry, el.editCountriesInput.value);
      el.editCountriesInput.value = "";
      el.editCountriesInput.focus();
    });
    el.editCountriesInput.addEventListener("keydown", (evt) => {
      if (evt.key !== "Enter") return;
      evt.preventDefault();
      el.editCountriesAddBtn.click();
    });
  }
  if (el.editCountriesChips) {
    el.editCountriesChips.addEventListener("click", (evt) => {
      const btn = evt.target.closest(".chip-remove");
      if (!btn) return;
      editExtraCountries = removeExtraCountry(editExtraCountries, el.editCountriesChips, btn.dataset.country);
    });
  }
  if (el.editCountry) {
    el.editCountry.addEventListener("change", () => {
      editExtraCountries = removeExtraCountry(editExtraCountries, el.editCountriesChips, el.editCountry.value);
    });
  }
  if (el.holidayForm.elements.location) {
    el.holidayForm.elements.location.addEventListener("input", () => {
      const countryManual = el.holidayForm.dataset.countryManual === "true";
      if (countryManual) return;
      const inferred = inferCountryFromLocation(el.holidayForm.elements.location.value);
      if (el.holidayForm.elements.country) {
        el.holidayForm.elements.country.value = inferred || "United Kingdom";
      }
    });
  }
  el.holidayForm.addEventListener("change", (evt) => {
    const target = evt.target;
    if (target && target.matches('input[name="person"], input[name="workTrip"]')) {
      updateHolidayAllowanceWarning();
    }
    if (target && target.matches('input[name="workTrip"]')) {
      syncAddHolidayFormLabels();
      syncAddForm();
      // A work trip is usually just one person travelling - default to Ben
      // rather than leaving everyone checked, so the common case needs no
      // extra clicks. Only applies when ticking it on; unticking leaves
      // whatever's selected alone.
      if (target.checked) {
        for (const node of el.holidayForm.querySelectorAll('input[name="person"]')) {
          node.checked = node.value === "Ben";
        }
        updateHolidayAllowanceWarning();
      }
    }
  });
  for (const node of el.holidayForm.querySelectorAll('input[name="startHalf"], input[name="endHalf"]')) {
    node.addEventListener("change", () => syncAddForm());
  }
}

if (el.editHolidayForm) {
  el.editHolidayForm.dataset.endDateManual = "true";
  const syncEditForm = () => {
    const start = el.editHolidayForm.elements.startDate.value;
    const end = el.editHolidayForm.elements.endDate.value;
    const startHalf = el.editHolidayForm.elements.startHalf.value || "am";
    const endHalf = el.editHolidayForm.elements.endHalf.value || "pm";
    if (!start) return;

    const isWorkTrip = Boolean(el.editHolidayForm.elements.workTrip?.checked);
    if (start && end) {
      el.editHolidayForm.elements.tripLength.value = String(calcTripLength(start, end, startHalf, endHalf));
      el.editHolidayForm.elements.daysOffWork.value = isWorkTrip ? "0" : String(businessDaysOffWork(start, end, startHalf, endHalf));
    } else {
      el.editHolidayForm.elements.tripLength.value = "";
      el.editHolidayForm.elements.daysOffWork.value = "";
    }
  };
  el.editHolidayForm.elements.startDate.addEventListener("change", () => {
    const endManual = el.editHolidayForm.dataset.endDateManual === "true";
    if (!endManual && el.editHolidayForm.elements.startDate.value) {
      el.editHolidayForm.elements.endDate.value = el.editHolidayForm.elements.startDate.value;
    }
    syncEditForm();
  });
  el.editHolidayForm.elements.endDate.addEventListener("change", () => {
    const end = el.editHolidayForm.elements.endDate.value;
    el.editHolidayForm.dataset.endDateManual = end ? "true" : "false";
    syncEditForm();
  });
  for (const node of el.editHolidayForm.querySelectorAll('input[name="startHalf"], input[name="endHalf"]')) {
    node.addEventListener("change", () => syncEditForm());
  }
  if (el.editHolidayForm.elements.workTrip) {
    el.editHolidayForm.elements.workTrip.addEventListener("change", (evt) => {
      syncEditForm();
      syncEditPeopleLabel();
      if (evt.target.checked) {
        for (const node of el.editHolidayForm.querySelectorAll('input[name="editPerson"]')) {
          node.checked = node.value === "Ben";
        }
      }
    });
  }
}

if (el.editHolidayForm) el.editHolidayForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!db) return;
  const form = e.currentTarget;
  const data = new FormData(form);
  const id = Number(data.get("holidayId"));
  const location = String(data.get("location") || "").trim();
  const country = String(data.get("country") || "").trim();
  const startDate = String(data.get("startDate") || "");
  const startHalf = String(data.get("startHalf") || "am");
  const endDate = String(data.get("endDate") || "");
  const endHalf = String(data.get("endHalf") || "pm");
  const status = String(data.get("status") || "planning").toLowerCase();
  const safeStatus = HOLIDAY_STATUSES.includes(status) ? status : "planning";
  const isWorkTrip = Boolean(form.elements.workTrip?.checked);
  const tripLength = calcTripLength(startDate, endDate, startHalf, endHalf);
  const daysOffWork = isWorkTrip ? 0 : businessDaysOffWork(startDate, endDate, startHalf, endHalf);
  const selected = Array.from(el.editHolidayForm.querySelectorAll('input[name="editPerson"]:checked')).map((n) => n.value);

  if (!id || !location || !startDate || !endDate || !tripLength) {
    setStatusMessage("Please complete all edit fields.", true);
    return;
  }
  if (!selected.length) {
    setStatusMessage("Select at least one person for this holiday.", true);
    return;
  }
  const peopleDays = {};
  for (const name of selected) peopleDays[name] = Number((isWorkTrip ? tripLength : daysOffWork).toFixed(2));

  const previousHoliday = state.holidays.find((h) => String(h.id) === String(id));
  const previousYear = previousHoliday ? new Date(previousHoliday.startDate).getFullYear() : null;
  const countries = [country, ...editExtraCountries].filter(Boolean);

  try {
    await updateHoliday(id, {
      location,
      country,
      countries,
      start_date: startDate,
      start_half: startHalf,
      end_date: endDate,
      end_half: endHalf,
      days: tripLength,
      days_off_work: daysOffWork,
      status: safeStatus,
      people_days: peopleDays,
      is_work_trip: isWorkTrip,
    });
    const nextYear = new Date(startDate).getFullYear();
    if (previousYear !== null && previousYear !== nextYear) await reloadHolidaysForYear(previousYear);
    await reloadHolidaysForYear(nextYear);
    render();
    closeEditHolidayModal();
    setStatusMessage(`Updated holiday: ${location}.`);
  } catch (err) {
    const reason = err?.message || "Unknown error";
    setStatusMessage(`Could not update holiday in Supabase: ${reason}`, true);
  }
});

if (el.removeHoliday) el.removeHoliday.addEventListener("click", async () => {
  if (!db || !el.editHolidayForm) return;
  const id = Number(el.editHolidayForm.elements.holidayId.value);
  if (!id) return;
  const ok = window.confirm("Remove this trip? This cannot be undone.");
  if (!ok) return;
  const removedYear = state.holidays.find((h) => String(h.id) === String(id))?.startDate;
  try {
    await deleteHoliday(id);
    if (removedYear) await reloadHolidaysForYear(new Date(removedYear).getFullYear());
    render();
    closeEditHolidayModal();
    setStatusMessage("Trip removed.");
  } catch (err) {
    const reason = err?.message || "Unknown error";
    setStatusMessage(`Could not remove trip: ${reason}`, true);
  }
});

if (el.tableTab) el.tableTab.addEventListener("click", () => toggleView("table"));
if (el.calendarTab) el.calendarTab.addEventListener("click", () => toggleView("calendar"));
if (el.hideCompleted) el.hideCompleted.addEventListener("change", (e) => {
  state.hideCompleted = Boolean(e.target.checked);
  writeHideCompletedPref(state.hideCompleted);
  render();
});
if (el.yearSelect) el.yearSelect.addEventListener("change", async (e) => {
  await setYear(e.target.value);
  renderBankHolidayList();
});
if (el.yearPrev) el.yearPrev.addEventListener("click", async () => {
  await setYear(state.year - 1);
  renderBankHolidayList();
});
if (el.yearNext) el.yearNext.addEventListener("click", async () => {
  await setYear(state.year + 1);
  renderBankHolidayList();
});
function setAuthedUI(authed) {
  const gate = document.getElementById("auth-gate");
  const app = document.getElementById("app-main");
  if (gate) gate.classList.toggle("hidden", authed);
  // Only ever hide app-main here (on sign-out/no session) — revealing it is
  // deferred until data has actually finished loading, via revealApp(), so we
  // don't flash the empty unpopulated shell while the DB call is in flight.
  if (!authed) {
    if (app) app.classList.add("hidden");
    // No session to load data for — stop showing the initial full-page
    // spinner (visible by default from first paint) and let the sign-in form
    // through instead.
    hidePageLoading();
  }
}

function revealApp() {
  document.getElementById("app-main")?.classList.remove("hidden");
}

function showUserInfo(session) {
  const userEmailEl = document.getElementById("user-email");
  if (userEmailEl) {
    userEmailEl.textContent = session?.user?.email || "";
  }
}

// Sign-out — wired unconditionally so it works even if db init has issues
document.getElementById("sign-out-btn")?.addEventListener("click", async () => {
  if (db) {
    await db.auth.signOut();
  }
  // Clear Supabase localStorage keys as fallback
  Object.keys(localStorage).forEach(k => {
    if (k.startsWith("sb-")) localStorage.removeItem(k);
  });
  setAuthedUI(false);
  showUserInfo(null);
  location.reload();
});

(async function init() {
  if (!db) {
    // Nothing will ever call setAuthedUI() to clear the default full-page
    // spinner in this case — fall back to the sign-in form so the user isn't
    // stuck looking at a spinner forever if Supabase failed to initialize.
    hidePageLoading();
    document.getElementById("auth-gate")?.classList.remove("hidden");
    return;
  }

  const signInForm = document.getElementById("sign-in-form");
  const authError = document.getElementById("auth-error");

  if (signInForm) {
    signInForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (authError) authError.textContent = "";
      const email = document.getElementById("sign-in-email").value;
      const password = document.getElementById("sign-in-password").value;
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error && authError) authError.textContent = error.message;
    });
  }

  let dataLoaded = false;
  async function loadAppData() {
    if (dataLoaded) return;
    dataLoaded = true;
    try {
      populateCountrySelect(el.addCountry, "United Kingdom");
      populateCountrySelect(el.editCountry, "United Kingdom");
      populateRecognizedCountriesDatalist();
      await loadData();
      render();
    } catch (err) {
      console.error("[MHP] loadAppData error:", err);
    } finally {
      // Reveal the app whether the load succeeded or failed — otherwise a
      // failed DB call leaves the user stuck behind the loading overlay forever.
      revealApp();
    }
  }

  db.auth.onAuthStateChange((_event, session) => {
    if (session) {
      setAuthedUI(true);
      showUserInfo(session);
      // Defer to avoid Supabase internal lock in Safari
      setTimeout(() => loadAppData(), 0);
    } else {
      setAuthedUI(false);
      showUserInfo(null);
    }
  });

  const { data: { session } } = await db.auth.getSession();
  if (session) {
    setAuthedUI(true);
    showUserInfo(session);
    await loadAppData();
  } else {
    setAuthedUI(false);
  }
})();

// Burndown picks a phone-sized layout by container width, so redo it when
// rotating or resizing across that threshold.
let burndownNarrow = null;
window.addEventListener("resize", () => {
  if (!el.holidayBurndown) return;
  const narrow = (el.holidayBurndown.clientWidth || window.innerWidth) < 640;
  if (narrow === burndownNarrow) return;
  burndownNarrow = narrow;
  renderHolidayBurndown();
});
