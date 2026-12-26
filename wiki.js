const API_URL = "https://apis.ccbp.in/wiki-search?search=";
const RECENT_KEY = "lorevia:recent";
const THEME_KEY = "lorevia:theme";
const TOPICS = [
  ["Black holes", "Where gravity wins"],
  ["Ancient Rome", "Republic to empire"],
  ["Artificial intelligence", "Machines that learn"],
  ["Coral reef", "Cities under the sea"],
  ["Renaissance", "Art and rediscovery"],
  ["Ada Lovelace", "The first programmer"],
];

const $ = (id) => document.getElementById(id);
const form = $("searchForm");
const input = $("searchInput");
const resultsEl = $("searchResults");
const statusEl = $("status");
const recentEl = $("recent");
const recentList = $("recentList");
const reader = $("reader");
const wide = matchMedia("(min-width: 1024px)"); // reader docks beside the list

let controller = null;
let currentQuery = "";
let entries = []; // decoded results of the current search
let selected = 0;

/* ---------- Helpers ---------- */
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

function icon(path) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(ns, "path");
  p.setAttribute("d", path);
  svg.append(p);
  return svg;
}

function store(key, value) {
  try { localStorage.setItem(key, value); } catch (e) { /* storage blocked */ }
}

function getRecent() {
  try {
    const list = JSON.parse(localStorage.getItem(RECENT_KEY));
    return Array.isArray(list) ? list.filter((q) => typeof q === "string") : [];
  } catch (e) {
    return [];
  }
}

/* Wrap matches of the query in <mark> without using innerHTML. */
function highlight(text, query) {
  const words = query.split(/\s+/).filter((w) => w.length > 2)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return [text];
  return text.split(new RegExp(`(${words.join("|")})`, "gi"))
    .map((part, i) => (i % 2 ? el("mark", { textContent: part }) : part));
}

/* The API returns HTML entities (&quot;, &#039;); turn them into plain text. */
function decode(text = "") {
  return new DOMParser().parseFromString(text, "text/html").body.textContent;
}

function safeUrl(link) {
  try {
    const url = new URL(link);
    return ["http:", "https:"].includes(url.protocol) ? url : null;
  } catch (e) {
    return null;
  }
}

/* ---------- Rendering ---------- */
function renderRecent() {
  const list = getRecent();
  recentEl.hidden = list.length === 0;
  recentList.replaceChildren(...list.map((q) => {
    const button = el("button", { type: "button", textContent: q, onclick: () => search(q) });
    if (q === currentQuery) button.setAttribute("aria-current", "true");
    return el("li", {}, button);
  }));
}

function toEntry(result) {
  const url = safeUrl(result.link);
  if (!url) return null;
  let description = decode(result.description).trim();
  // Snippets are cut off mid-sentence, so mark the cut.
  if (description && !/[.!?…]$/.test(description)) description += "…";
  return { title: decode(result.title), url, description: description || "No description available." };
}

/* Each topic gets its own cover, derived from its title so it never changes. */
function cover(title) {
  let hash = 2166136261; // FNV-1a spreads similar titles across the colour wheel
  for (const ch of title) hash = Math.imul(hash ^ ch.codePointAt(0), 16777619) >>> 0;
  const node = el("span", { className: `cover pattern-${hash % 4}` },
    el("span", { textContent: (title.match(/[\p{L}\p{N}]/u) || ["•"])[0].toUpperCase() }));
  node.style.setProperty("--hue", hash % 360);
  node.setAttribute("aria-hidden", "true");
  return node;
}

function card(entry, query, index) {
  const button = el("button", { type: "button", className: "card", onclick: () => select(index, { open: true }) },
    cover(entry.title),
    el("span", { className: "card-body" },
      el("strong", { textContent: entry.title }),
      el("span", { className: "card-text" }, ...highlight(entry.description, query))));
  button.style.animationDelay = `${Math.min(index, 8) * 40}ms`;
  return el("li", {}, button);
}

function renderReader() {
  const entry = entries[selected];
  if (!entry) return;

  const copyLabel = el("span", { textContent: "Copy link" });
  const copy = el("button", { type: "button", className: "pill" },
    icon("M9 9h11v11H9zM5 15H4V4h11v1"), copyLabel);
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(entry.url.href);
      copyLabel.textContent = "Copied";
    } catch (e) {
      copyLabel.textContent = "Copy failed";
    }
    setTimeout(() => (copyLabel.textContent = "Copy link"), 1800);
  };

  const step = (delta, label, path) => {
    const button = el("button", { type: "button", className: "icon-btn", disabled: !entries[selected + delta] }, icon(path));
    button.setAttribute("aria-label", label);
    button.onclick = () => {
      select(selected + delta);
      // Keep keyboard focus in the reader after it re-renders.
      (reader.querySelector(`[aria-label="${label}"]:enabled`) || reader.querySelector(".icon-btn:enabled"))?.focus({ preventScroll: true });
    };
    return button;
  };

  const close = el("button", { type: "button", className: "icon-btn reader-close", onclick: () => reader.close() },
    icon("M6 6l12 12M18 6 6 18"));
  close.setAttribute("aria-label", "Close");

  reader.replaceChildren(
    el("div", { className: "reader-art" }, cover(entry.title), close),
    el("div", { className: "reader-body" },
      el("p", { className: "eyebrow", textContent: `${selected + 1} of ${entries.length}` }),
      el("h2", { id: "readerTitle", textContent: entry.title }),
      el("p", { className: "reader-text" }, ...highlight(entry.description, currentQuery)),
      el("div", { className: "actions" },
        el("a", { className: "search-btn", href: entry.url.href, target: "_blank", rel: "noopener noreferrer", textContent: "Read full article" }),
        el("button", { type: "button", className: "pill", textContent: "Explore this topic", onclick: () => search(entry.title) }),
        copy),
      el("div", { className: "pager" },
        step(-1, "Previous result", "M15 6l-6 6 6 6"),
        step(1, "Next result", "M9 6l6 6-6 6"))));
}

/* Desktop: always docked. Smaller screens: a sheet, opened on demand. */
function select(index, { open = false } = {}) {
  selected = index;
  resultsEl.querySelectorAll(".card").forEach((c, i) => c.setAttribute("aria-current", String(i === index)));
  renderReader();
  reader.scrollTop = 0;
  if (open && !wide.matches && !reader.open) reader.showModal();
}

function clearReader() {
  entries = [];
  if (reader.open) reader.close();
  reader.replaceChildren();
}

function dockReader() {
  if (reader.open) reader.close();
  if (!wide.matches || !entries.length) return;
  const focused = document.activeElement;
  reader.show(); // show() moves focus into the dialog, so put it back
  if (focused && focused !== document.body) focused.focus({ preventScroll: true });
  else document.activeElement.blur();
}

function showNotice(heading, message, onRetry) {
  const notice = el("div", { className: "notice" },
    el("h3", { textContent: heading }),
    el("p", { textContent: message }));
  if (onRetry) {
    notice.append(el("button", { type: "button", className: "search-btn", textContent: "Try again", onclick: onRetry }));
  }
  resultsEl.replaceChildren(notice);
}

function showLoading() {
  const skeletons = Array.from({ length: 5 }, () => el("li", {}, el("div", { className: "skeleton" })));
  resultsEl.replaceChildren(el("ul", { className: "cards" }, ...skeletons));
}

/* ---------- Search ---------- */
async function search(rawQuery, { push = true } = {}) {
  const query = rawQuery.trim();
  if (!query) return showHome({ push });

  if (controller) controller.abort();
  const request = (controller = new AbortController());
  const timeout = setTimeout(() => request.abort("timeout"), 12000);

  currentQuery = query;
  input.value = query;
  input.blur();
  document.body.classList.remove("is-home");
  document.title = `${query} · Lorevia`;
  const address = `?q=${encodeURIComponent(query)}`;
  if (push && location.search !== address) history.pushState(null, "", address);

  store(RECENT_KEY, JSON.stringify([query, ...getRecent().filter((q) => q.toLowerCase() !== query.toLowerCase())].slice(0, 8)));
  renderRecent();
  statusEl.textContent = `Searching for “${query}”…`;
  clearReader();
  showLoading();
  window.scrollTo(0, 0);

  try {
    const response = await fetch(API_URL + encodeURIComponent(query), { signal: request.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { search_results: results = [] } = await response.json();
    if (request !== controller) return; // a newer search replaced this one

    entries = results.map(toEntry).filter(Boolean);
    const cards = entries.map((entry, i) => card(entry, query, i));
    if (!cards.length) {
      statusEl.textContent = `No results for “${query}”`;
      showNotice("Nothing found", "Check the spelling or try a broader term.");
      return;
    }
    statusEl.textContent = `${cards.length} ${cards.length === 1 ? "result" : "results"} for “${query}”`;
    resultsEl.replaceChildren(el("ul", { className: "cards" }, ...cards));
    select(0);
    dockReader();
  } catch (error) {
    if (request !== controller) return;
    console.error(error);
    statusEl.textContent = "Search failed";
    showNotice("We couldn’t reach the library", "Check your connection and try again.", () => search(query));
  } finally {
    clearTimeout(timeout);
  }
}

function showHome({ push = true } = {}) {
  if (controller) controller.abort();
  controller = null;
  currentQuery = "";
  input.value = "";
  statusEl.textContent = "";
  clearReader();
  resultsEl.replaceChildren();
  document.body.classList.add("is-home");
  document.title = "Lorevia · Explore any topic";
  if (push && location.search) history.pushState(null, "", location.pathname);
  renderRecent();
}

/* ---------- Theme: the new one spreads over the old like liquid ink ---------- */
let themeTransition = null;

/* Clip-path keyframes for a blob that grows from (x, y), tendrils first. */
function inkFrames(x, y) {
  const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const points = 240;
  const frames = 18;
  const tendrils = Array.from({ length: 20 }, (_, i) => ({
    angle: ((i + Math.random() * 0.7) / 20) * Math.PI * 2,
    width: 0.055 + Math.random() * 0.07,
    length: 0.1 + Math.random() * 0.26,
  }));
  const phase = Math.random() * Math.PI * 2;

  // How far the tendrils stick out, per direction.
  const spikes = Array.from({ length: points }, (_, i) => {
    const angle = (i / points) * Math.PI * 2;
    return tendrils.reduce((sum, t) => {
      const gap = Math.atan2(Math.sin(angle - t.angle), Math.cos(angle - t.angle));
      return Math.max(sum, t.length * Math.exp(-((gap / t.width) ** 2)));
    }, 0);
  });

  return Array.from({ length: frames + 1 }, (_, f) => {
    const time = f / frames;
    const grow = time < 0.5 ? 4 * time ** 3 : 1 - (-2 * time + 2) ** 3 / 2; // ease in-out
    const stretch = Math.sin(Math.PI * Math.min(1, grow * 1.15)); // 0 → 1 → 0
    const shape = spikes.map((spike, i) => {
      const angle = (i / points) * Math.PI * 2;
      const ripple = 0.05 * Math.sin(angle * 7 + phase + time * 5) + 0.03 * Math.sin(angle * 13 - time * 7);
      const radius = f === 0 ? 0 : reach * Math.max(0, grow * 1.02 + (spike + ripple) * Math.max(0, stretch));
      return `${(x + radius * Math.cos(angle)).toFixed(1)}px ${(y + radius * Math.sin(angle)).toFixed(1)}px`;
    });
    return `polygon(${shape.join(",")})`;
  });
}

function toggleTheme() {
  const root = document.documentElement;
  const isDark = root.dataset.theme
    ? root.dataset.theme === "dark"
    : matchMedia("(prefers-color-scheme: dark)").matches;
  const next = isDark ? "light" : "dark";
  const apply = () => {
    root.dataset.theme = next;
    store(THEME_KEY, next);
  };

  // Older browsers and reduced-motion users get an instant switch.
  if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return apply();
  if (themeTransition) return; // let the running spread finish

  const box = $("themeBtn").getBoundingClientRect();
  const clipPath = inkFrames(box.left + box.width / 2, box.top + box.height / 2);
  root.classList.add("theme-switching");
  const transition = (themeTransition = document.startViewTransition(apply));
  transition.ready
    .then(() => {
      root.animate({ clipPath }, { duration: 1000, easing: "linear", fill: "both", pseudoElement: "::view-transition-new(root)" });
    })
    .catch(() => {}); // skipped transition: the theme is already applied
  transition.finished.finally(() => {
    root.classList.remove("theme-switching");
    themeTransition = null;
  });
}

/* ---------- Events ---------- */
form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (input.value.trim()) search(input.value);
  else input.focus();
});

// Clearing the field (the native "x") returns home.
input.addEventListener("search", () => { if (!input.value) showHome(); });

$("homeLink").addEventListener("click", (event) => {
  event.preventDefault();
  showHome();
});

$("clearRecent").addEventListener("click", () => {
  store(RECENT_KEY, "[]");
  renderRecent();
});

$("themeBtn").addEventListener("click", toggleTheme);

document.addEventListener("keydown", (event) => {
  if (event.key === "/" && document.activeElement !== input && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    input.focus();
  }
});

wide.addEventListener("change", dockReader);
// Tapping the dimmed backdrop closes the sheet.
reader.addEventListener("click", (event) => {
  if (event.target === reader && !wide.matches) reader.close();
});

function fromAddress() {
  const query = new URLSearchParams(location.search).get("q") || "";
  if (query.trim()) search(query, { push: false });
  else showHome({ push: false });
}
window.addEventListener("popstate", fromAddress);

$("topics").replaceChildren(...TOPICS.map(([name, blurb]) =>
  el("li", {}, el("button", { type: "button", className: "topic", onclick: () => search(name) },
    el("strong", { textContent: name }),
    el("span", { textContent: blurb })))));

fromAddress();
