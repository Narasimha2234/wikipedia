const API_URL = "https://apis.ccbp.in/wiki-search?search=";
const RECENT_KEY = "folio:recent";
const THEME_KEY = "folio:theme";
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

let controller = null;
let currentQuery = "";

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

function card(result, query, index) {
  const url = safeUrl(result.link);
  if (!url) return null;
  const title = decode(result.title);
  let description = decode(result.description).trim();
  // Snippets are cut off mid-sentence, so mark the cut.
  if (description && !/[.!?…]$/.test(description)) description += "…";

  const copyLabel = el("span", { textContent: "Copy link" });
  const copy = el("button", { type: "button", className: "copy-btn" },
    icon("M9 9h11v11H9zM5 15H4V4h11v1"), copyLabel);
  copy.setAttribute("aria-label", `Copy link to ${title}`);
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(url.href);
      copyLabel.textContent = "Copied";
    } catch (e) {
      copyLabel.textContent = "Copy failed";
    }
    setTimeout(() => (copyLabel.textContent = "Copy link"), 1800);
  };

  const article = el("article", { className: "card" },
    el("h3", {}, el("a", { href: url.href, textContent: title, target: "_blank", rel: "noopener noreferrer" })),
    el("p", {}, ...highlight(description || "No description available.", query)),
    el("div", { className: "card-foot" },
      el("span", { className: "card-url", textContent: url.hostname }),
      copy));
  article.style.animationDelay = `${Math.min(index, 8) * 40}ms`;
  return el("li", {}, article);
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
  document.title = `${query} · Folio`;
  const address = `?q=${encodeURIComponent(query)}`;
  if (push && location.search !== address) history.pushState(null, "", address);

  store(RECENT_KEY, JSON.stringify([query, ...getRecent().filter((q) => q.toLowerCase() !== query.toLowerCase())].slice(0, 8)));
  renderRecent();
  statusEl.textContent = `Searching for “${query}”…`;
  showLoading();
  window.scrollTo(0, 0);

  try {
    const response = await fetch(API_URL + encodeURIComponent(query), { signal: request.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { search_results: results = [] } = await response.json();
    if (request !== controller) return; // a newer search replaced this one

    const cards = results.map((r, i) => card(r, query, i)).filter(Boolean);
    if (!cards.length) {
      statusEl.textContent = `No results for “${query}”`;
      showNotice("Nothing found", "Check the spelling or try a broader term.");
      return;
    }
    statusEl.textContent = `${cards.length} ${cards.length === 1 ? "result" : "results"} for “${query}”`;
    resultsEl.replaceChildren(el("ul", { className: "cards" }, ...cards));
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
  resultsEl.replaceChildren();
  document.body.classList.add("is-home");
  document.title = "Folio · Wikipedia Search";
  if (push && location.search) history.pushState(null, "", location.pathname);
  renderRecent();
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

$("themeBtn").addEventListener("click", () => {
  const root = document.documentElement;
  const isDark = root.dataset.theme
    ? root.dataset.theme === "dark"
    : matchMedia("(prefers-color-scheme: dark)").matches;
  root.dataset.theme = isDark ? "light" : "dark";
  store(THEME_KEY, root.dataset.theme);
});

document.addEventListener("keydown", (event) => {
  if (event.key === "/" && document.activeElement !== input && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    input.focus();
  }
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
