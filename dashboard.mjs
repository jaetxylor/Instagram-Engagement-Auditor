import { compareReports, demoReports, parseReport } from "./report.mjs";

const $ = selector => document.querySelector(selector);
const extensionMode = ["safari-web-extension:", "chrome-extension:", "moz-extension:"].includes(location.protocol)
  || globalThis.browser?.runtime?.getURL?.("index.html") === location.href;
const icon = name => `<svg aria-hidden="true"><use href="#${name}"/></svg>`;
const escape = text => String(text ?? "").replace(/[&<>"']/g, ch => ({
  "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
})[ch]);
const format = (value, places = 0) => value == null ? "—" : value.toLocaleString("en-US", {
  minimumFractionDigits: places, maximumFractionDigits: places
});
const pct = (value, places = 1) => value == null ? "—" : format(value, places) + "%";
const date = (iso, year = true) => iso ? new Date(iso).toLocaleDateString("en-GB", {
  month:"short", day:"numeric", year:year ? "numeric" : undefined
}) : "Undated";
const groups = {
  active: ["Active", "#7152ee"],
  low: ["Low activity", "#ff9174"],
  uncertain: ["Uncertain", "#dbac33"],
  inactiveHigh: ["No activity seen", "#c4b9fa"],
  inactiveLikely: ["Likely inactive", "#a49bd9"]
};
const viewTitles = { overview:"Audience overview", followers:"Followers", posts:"Post performance" };
let current, previous, diff, sample, view, page, visible;
let series = "er";
const pageSize = 25;

function useReports(latest, earlier = null, isDemo = false, confirmSameAccount = false) {
  // Validate first. A failed comparison must not replace the open report.
  const comparison = earlier && compareReports(latest, earlier, { confirmSameAccount });
  current = latest;
  previous = earlier;
  diff = comparison;
  sample = isDemo;
  $("#badge").textContent = sample ? "Sample data" : `V${current.version}`;
  $("#clear").hidden = sample;
  $("#dates").innerHTML = icon("calendar") + date(current.completedAt ?? current.exportedAt) +
    (previous ? ` <span>vs ${date(previous.completedAt ?? previous.exportedAt)}</span>` : "");
  const notes = [];
  if (current.version.startsWith("3.0.")) notes.push("Legacy report. V3.0 could overstate confidence when posts had missing data.");
  if (current.erFollowers != null && current.erFollowers !== current.followers.length) {
    notes.push(`Engagement rates use the profile count of ${format(current.erFollowers)} followers. The scan returned ${format(current.followers.length)} accounts. List changes may reflect incomplete data.`);
  }
  if (current.unknownPosts) notes.push(`${format(current.unknownPosts)} of ${format(current.posts.length)} posts have unknown coverage.`);
  if (current.confidence === "low") notes.push("Low confidence. Missing interactions do not establish inactivity.");
  if (current.settings && (!current.settings.likes || !current.settings.comments)) {
    notes.push(`Only ${current.settings.likes ? "likes" : "comments"} were scanned for identities.`);
  }
  if (previous && previous.version[0] !== current.version[0]) {
    notes.push("Comparing V3 and V4 by account ID. Scoring, coverage and scan settings can differ between versions.");
  } else if (previous && (previous.version !== current.version || previous.posts.length !== current.posts.length ||
      JSON.stringify(previous.settings) !== JSON.stringify(current.settings))) {
    notes.push("The two audits differ in version, settings or post count. Interpret changes with care.");
  }
  $("#context").textContent = notes.join(" ");
  $("#context").hidden = !notes.length;
  const settings = current.settings;
  $("#method").textContent = (current.coverage == null ? "Identity coverage is unknown. " :
    `The scanner matched ${pct(current.coverage)} of known interaction totals to identities (${current.confidence} confidence). `) +
    (settings ? `Engaged followers with participation below ${settings.lowPct}% or activity on ${settings.lowPosts} or fewer posts are labelled low activity.` : "Classification thresholds were not saved in this export.");
  series = "er";
  renderOverview();
  navigate("overview");
}

function loadSample() {
  const pair = demoReports();
  useReports(pair.current, pair.previous, true);
}

function delta(value, places = 0, unit = "") {
  if (value == null) return "";
  const n = Number(value.toFixed(places));
  const sign = n > 0 ? "+" : "";
  return `<span class="delta ${n > 0 ? "up" : n < 0 ? "down" : ""}">${sign}${format(n, places)}${unit}</span>`;
}

function renderOverview() {
  const d = diff?.delta;
  const stats = [
    ["Followers","users","#6a47df","#f0ecff",format(current.followers.length),delta(d?.followers)],
    ["Engagement rate","pulse","#d53c83","#ffebf3",pct(current.profileER, 2),delta(d?.profileER, 2, " pp")],
    ["Avg. likes","heart","#e06445","#fff0e8",format(current.avgLikes, 1),delta(d?.avgLikes, 1)],
    ["Avg. comments","chat","#16816f","#e1f8f3",format(current.avgComments, 1),delta(d?.avgComments, 1)]
  ];
  $("#metrics").innerHTML = stats.map(([title, glyph, fg, bg, value, change]) =>
    `<div class="card metric"><div class="kpiTitle"><span style="--bg:${bg};--fg:${fg}">${icon(glyph)}</span>${title}</div>
     <div class="kpi"><strong>${value}</strong>${change}</div></div>`).join("");
  const counts = {};
  for (const row of current.followers) counts[row.statusKey] = (counts[row.statusKey] || 0) + 1;
  const total = current.followers.length;
  const engaged = (counts.active || 0) + (counts.low || 0);
  let offset = 0, slices = "", legend = "";
  for (const [key, [label, color]] of Object.entries(groups)) {
    if (!counts[key]) continue;
    const portion = counts[key] * 100 / total;
    const arc = portion === 100 ? 100 : Math.max(portion * .88, portion - .65);
    slices += `<circle cx="90" cy="90" r="77" fill="none" stroke="${color}" stroke-width="19" pathLength="100"
      stroke-dasharray="${arc} ${100 - arc}" stroke-dashoffset="${-offset}" transform="rotate(-90 90 90)"/>`;
    offset += portion;
    legend += `<button class="legendRow" data-group="${key}" style="--dot:${color}">${label}<b>${format(counts[key])}</b><span>${pct(portion)}</span></button>`;
  }
  $("#mixNote").textContent = `${format(engaged)} of ${format(total)} followers engaged`;
  $("#ring").innerHTML = `<svg viewBox="0 0 180 180" width="165" height="165" aria-hidden="true">
    <circle cx="90" cy="90" r="77" fill="none" stroke="#f4f3fa" stroke-width="19"/>${slices}</svg>
    <div><b>${total ? pct(engaged / total * 100) : "—"}</b>Engaged</div>`;
  $("#legend").innerHTML = legend || '<div class="empty">No followers in this report.</div>';
  const best = current.posts.filter(p => p.er != null).sort(by("er")).slice(0, 3);
  $("#best").innerHTML = best.length ? postTable(best, true) : '<p class="empty">No posts with both totals and a follower count.</p>';
  $("#manage").textContent = diff ? "Manage" : "Compare";
  const changes = diff ? [
    ["added","Newly listed",diff.added.length],["removed","No longer listed",diff.removed.length],
    ["retained","In both audits",diff.retained]
  ] : [];
  $("#movement").innerHTML = diff ? changes.map(([key, label, n]) =>
    `<button class="changeLine" data-group="${key}"><span>${label}</span><b>${format(n)} ${icon("right")}</b></button>`
  ).join("") + "<p>Changes reflect the returned lists. A missing account does not confirm an unfollow.</p>" :
    "<p>Add an earlier JSON export for the same account to see which followers are new, missing or in both audits.</p>";
}

// Each position represents one post, ordered by publication date. Split the
// area at missing values so a hidden like count never looks like a zero.
function drawChart() {
  const chart = $("#chart"), w = chart.clientWidth, h = chart.clientHeight;
  if (!w || !current) return;
  for (const button of $("#series").children) button.setAttribute("aria-pressed", button.dataset.key === series);
  const posts = current.posts.slice(-24);
  const values = posts.map(p => p[series]);
  const label = { er:"Engagement rate", likeCount:"Likes", commentCount:"Comments" }[series];
  $("#plotNote").textContent = `${label} · ${current.posts.length > 24 ? "latest " : ""}${posts.length} post${posts.length === 1 ? "" : "s"}`;
  const known = values.filter(Number.isFinite);
  if (!known.length) {
    chart.innerHTML = '<div class="empty">No usable totals for this metric.</div>';
    return;
  }
  const peak = Math.max(...known) || 1;
  const base = 10 ** Math.floor(Math.log10(peak / 4));
  const step = Math.max(series === "er" ? 0 : 1, [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n => n * base * 4 >= peak) * base);
  const tick = n => Number(n.toPrecision(3)).toLocaleString("en-US", { notation:"compact", maximumSignificantDigits:3 }) + (series === "er" ? "%" : "");
  const left = Math.max(38, ...[1,2,3,4].map(i => tick(i * step).length * 7 + 9));
  const right = w - 22, bottom = h - 30;
  const dx = (right - left) / Math.max(posts.length - 1, 1);
  const x = i => posts.length === 1 ? (right + left) / 2 : left + i * dx;
  const y = v => bottom - (bottom - 13) * v / (4 * step);
  const color = { er:"#7050ed", likeCount:"#e06645", commentCount:"#178473" }[series];
  let svg = `<defs><linearGradient id="area" x2="0" y2="1"><stop stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity=".01"/></linearGradient></defs>`;
  for (let i = 0; i <= 4; i++) {
    const py = y(step * i);
    svg += `<path d="M${left} ${py}H${right}" stroke="#e6e6f0" stroke-dasharray="4 4"/>
      <text x="${left - 10}" y="${py + 4}" text-anchor="end">${tick(step * i)}</text>`;
  }
  const ticks = Math.max(1, Math.min(posts.length, Math.floor((right-left) / 76) + 1));
  for (let j = 0; j < ticks; j++) {
    const i = Math.round(j * (posts.length - 1) / Math.max(1, ticks - 1));
    svg += `<text x="${x(i)}" y="${h-5}" text-anchor="middle">${date(posts[i].date,false)}</text>`;
  }
  let points = [], controls = "";
  values.forEach((value,i) => {
    const px = x(i);
    if (value != null) {
      points.push(`${px},${y(value)}`);
      if (values[i+1] == null) {
        const line = points.join(" ");
        svg += `<polygon points="${x(i - points.length + 1)},${bottom} ${line} ${px},${bottom}" fill="url(#area)"/>
          <polyline points="${line}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>`;
        points = [];
      }
    }
    const tooltip = date(posts[i].date,false) + " · " + (series === "er" ? pct(value,2) : format(value));
    controls += `<button class="hit" data-i="${i}" aria-label="${label}, ${tooltip}" style="left:${px-Math.min(dx,40)/2}px;width:${Math.min(dx,40)}px"></button>`;
  });
  values.forEach((v,i) => {
    if (v != null) svg += `<circle cx="${x(i)}" cy="${y(v)}" r="${dx < 15 ? 2.6 : 4}" stroke="${color}" stroke-width="2" fill="white"/>`;
  });
  chart.innerHTML = `<svg width="${w}" height="${h}" fill="currentColor" aria-hidden="true">${svg}</svg>${controls}<div class="tooltip" hidden></div>`;
  const tip = chart.querySelector(".tooltip");
  for (const button of chart.querySelectorAll(".hit")) {
    const i = Number(button.dataset.i);
    button.onfocus = button.onmouseenter = button.onclick = () => {
      tip.textContent = button.getAttribute("aria-label").split(", ")[1];
      tip.hidden = false;
      tip.style.left = Math.max(70, Math.min(w-70, x(i))) + "px";
      tip.style.top = Math.max(24, y(values[i]) - 10) + "px";
    };
    button.onblur = button.onmouseleave = () => { tip.hidden = true; };
  }
}
new ResizeObserver(drawChart).observe($("#chart"));
$("#series").onclick = event => {
  if (!event.target.dataset.key) return;
  series = event.target.dataset.key;
  drawChart();
  $("#series [aria-pressed=true]").focus({preventScroll:true});
};

function by(key) {
  return (a, b) => {
    if (a[key] == null || b[key] == null) return (a[key] == null) - (b[key] == null);
    if (key === "username") return a[key].localeCompare(b[key]);
    if (key === "date" || key === "last") return b[key].localeCompare(a[key]);
    return b[key] - a[key];
  };
}

function postTable(posts, ranked = false) {
  const rows = posts.map((p,i) => `<tr>
    <td>${ranked ? `<span class="tile">${i+1}</span>` : ""}${date(p.date,!ranked)}
      ${!ranked && p.code ? ` · <a href="https://www.instagram.com/p/${encodeURIComponent(p.code)}/" target="_blank" rel="noopener noreferrer">${escape(p.code)}</a>` : ""}</td>
    <td data-label="Likes">${format(p.likeCount)}</td><td data-label="Comments">${format(p.commentCount)}</td>
    <td data-label="ER"><strong>${pct(p.er,2)}</strong></td><td class="optional" data-label="Coverage">${pct(p.coverage)}</td>
    </tr>`).join("");
  return `<table><thead><tr><th>Post date</th><th>Likes</th><th>Comments</th><th>ER</th><th class="optional">Coverage</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function followerTable(followers) {
  const rows = followers.map(row => {
    const [label, color] = groups[row.statusKey];
    return `<tr>
      <td><div class="person"><span class="tile">${escape((row.username[0] || "?").toUpperCase())}</span>
      <div>${row.username ? "@" + escape(row.username) : "Account " + escape(row.id)}<small>${escape(row.fullName)}</small></div></div></td>
      <td data-label="Likes">${format(row.likes)}</td><td data-label="Comments">${format(row.comments)}</td>
      <td data-label="Posts">${format(row.engagedPosts)}</td><td data-label="Participation">${pct(row.participation)}</td>
      <td class="optional" data-label="Last post">${row.last ? date(row.last,false) : "—"}</td>
      <td><span class="tag" title="${escape(row.status)}" style="--dot:${color}">${label}</span></td></tr>`;
  }).join("");
  return `<table><thead><tr><th>Account</th><th>Likes</th><th>Comments</th><th>Posts engaged</th><th>Participation</th><th class="optional">Last post</th><th>Engagement</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function navigate(next, group = "all") {
  view = next;
  $("h1").textContent = viewTitles[view];
  for (const button of $("nav").children) {
    if (button.dataset.view === view) button.setAttribute("aria-current","page");
    else button.removeAttribute("aria-current");
  }
  $("#overview").hidden = view !== "overview";
  $("#browser").hidden = view === "overview";
  if (view === "overview") {
    visible = [];
    $("#list").replaceChildren();
    $("#find").value = "";
    $("#listNote").textContent = "";
    drawChart();
  } else {
    const audience = view === "followers";
    $("#find").hidden = $("#filter").hidden = !audience;
    $("#find").value = "";
    const filters = { all:"All followers", mutual:"Mutuals", fans:"You do not follow",
      ...Object.fromEntries(Object.entries(groups).map(([key,[label]]) => [key,label])) };
    if (diff) Object.assign(filters,{ added:"Newly listed", removed:"No longer listed", retained:"In both audits" });
    const sorts = audience ? { score:"Top engagers", username:"Username A–Z", participation:"Most posts engaged", likes:"Most likes", comments:"Most comments", last:"Latest post engaged" }
      : { er:"Highest ER", date:"Newest first", likeCount:"Most likes", commentCount:"Most comments", coverage:"Most coverage" };
    const options = entries => Object.entries(entries).map(([k,v]) => new Option(v,k));
    $("#filter").replaceChildren(...options(filters));
    $("#filter").value = group;
    $("#sort").replaceChildren(...options(sorts));
    updateList();
  }
  window.scrollTo(0,0);
}

function updateList() {
  page = 0;
  if (view === "posts") visible = current.posts.slice();
  else {
    const q = $("#find").value.trim().toLowerCase().replace(/^@/,""), filter = $("#filter").value;
    let rows = current.followers;
    if (filter === "added" || filter === "removed") rows = diff[filter];
    else if (filter === "retained") {
      const added = new Set(diff.added.map(r => r.id));
      rows = rows.filter(r => !added.has(r.id));
    } else if (filter === "mutual" || filter === "fans") rows = rows.filter(r => r.mutual === (filter === "mutual"));
    else if (filter !== "all") rows = rows.filter(r => r.statusKey === filter);
    visible = rows.filter(r => !q || r.username.toLowerCase().includes(q) || r.fullName.toLowerCase().includes(q));
  }
  visible.sort(by($("#sort").value));
  showPage();
}

function showPage() {
  const count = visible.length;
  const items = visible.slice(page * pageSize, (page+1) * pageSize);
  const removed = $("#filter").value === "removed";
  $("#listNote").textContent = `${format(count)} ${view === "posts" ? "post" : "account"}${count === 1 ? "" : "s"}` +
    (removed ? " · Earlier audit data. A missing account does not confirm an unfollow." : "");
  $("#list").innerHTML = count ? (view === "posts" ? postTable(items) : followerTable(items)) :
    '<p class="empty">No matches. Try a different search or filter.</p>';
  $(".pagination").hidden = count <= pageSize;
  $("#page").textContent = `${page+1} of ${Math.ceil(count/pageSize)}`;
  $("#prev").disabled = !page;
  $("#next").disabled = (page+1)*pageSize >= count;
  $("#save").disabled = !count;
}
$("#overview").onclick = e => {
  const choice = e.target.closest("[data-group],[data-go]");
  if (choice) navigate(choice.dataset.go || "followers", choice.dataset.group);
};
for (const button of $("nav").children) button.onclick = () => navigate(button.dataset.view);
$("#find").oninput = $("#filter").onchange = $("#sort").onchange = updateList;
for (const [selector,step] of [["#prev",-1],["#next",1]]) $(selector).onclick = () => {
  page += step;
  showPage();
  $("#browser").scrollIntoView();
  $("h1").focus({preventScroll:true});
};

function csvCell(value) {
  let text = String(value ?? "");
  if (typeof value === "string" && /^\s*[=+@-]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"','""') + '"';
}
$("#save").onclick = () => {
  const fields = view === "posts" ? ["pk","code","date","likeCount","commentCount","er","coverage"]
    : ["id","username","fullName","mutual","likes","comments","engagedPosts","participation","score","last","status"];
  const rows = visible.map(row => fields.map(f => csvCell(row[f])).join(","));
  const file = new Blob(["\uFEFF",fields.join(","),"\r\n",rows.join("\r\n")], {type:"text/csv;charset=utf-8"});
  const link = document.createElement("a");
  link.download = `${sample ? "sample-" : ""}instagram-${view === "posts" ? "posts" : $("#filter").value + "-followers"}.csv`;
  link.href = URL.createObjectURL(file);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
};

// File contents stay in memory. Invalidate pending reads if the dialog closes
// or a different file is selected while an earlier read is in progress.
const files = $("#files"), form = $("#importForm");
let reading = 0;
function resetInput() {
  reading++;
  $("#permission").hidden = true;
  $("#confirm").checked = false;
  $("#read").disabled = false;
  $("#fileError").textContent = "";
}
function openFiles(compare) {
  resetInput();
  const reuse = compare && !sample;
  $("#fileTitle").textContent = compare ? "Compare audits" : "Open audit";
  $("#read").textContent = compare ? "Compare" : "Open audit";
  $("#nowFile").hidden = reuse;
  $("#latest").required = !reuse;
  $("#currentLabel").hidden = !reuse;
  $("#currentLabel").textContent = reuse ? `Current audit · ${date(current.completedAt ?? current.exportedAt)} · ${format(current.followers.length)} followers` : "";
  $("#pastFile").hidden = !compare;
  $("#earlier").required = compare;
  $("#remove").hidden = !(reuse && diff);
  files.showModal();
}
async function read(input) {
  const file = $(input).files[0];
  if (!file || file.size > 50 * 1024 * 1024) throw new Error("Choose an audit JSON file up to 50 MB.");
  return parseReport(await file.text());
}
form.onsubmit = async event => {
  event.preventDefault();
  const attempt = ++reading;
  $("#read").disabled = true;
  try {
    const latest = $("#nowFile").hidden ? current : await read("#latest");
    if (attempt !== reading) return;
    const prior = $("#pastFile").hidden ? null : await read("#earlier");
    if (attempt !== reading || !files.open) return;
    useReports(latest, prior, false, $("#confirm").checked);
    files.close();
  } catch (error) {
    if (attempt !== reading) return;
    $("#fileError").textContent = error.message;
    $("#permission").hidden = error.code !== "CONFIRM_ACCOUNT";
    $("#read").disabled = false;
  }
};
$("#latest").onchange = $("#earlier").onchange = resetInput;
files.onclose = () => { form.reset(); resetInput(); };
$("#openBtn").onclick = () => openFiles(false);
$("#compareBtn").onclick = $("#manage").onclick = () => openFiles(true);
$("#remove").onclick = () => { files.close(); useReports(current); };
$("#clear").onclick = () => {
  $("#currentLabel").textContent = "";
  loadSample();
};

const scanner = $("#scanner"), source = $("#source");
if (extensionMode) {
  $("#get").innerHTML = icon("check") + "Scan help";
  $("#how").textContent = $("#scannerTitle").textContent = "How to scan";
  $("#devices").hidden = $("#desktopSetup").hidden = $("#sourceDetails").hidden = true;
  $("#nativeSetup").hidden = false;
}
for (const button of document.querySelectorAll("[data-close]")) button.onclick = () => button.closest("dialog").close();
const appleDevice = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let device = appleDevice ? "apple" : /Android/.test(navigator.userAgent) ? "android" : "desktop";
let sourceRequest = 0;

async function showDevice(next) {
  device = next;
  const apple = next === "apple", desktop = next === "desktop";
  for (const b of $("#devices").children) b.setAttribute("aria-pressed", String(b.dataset.device === next));
  $("#mobileSetup").hidden = desktop;
  $("#desktopSetup").hidden = !desktop;
  $("#appleSetup").hidden = $("#iosHelp").hidden = !apple;
  $("#androidSetup").hidden = apple;
  $("#deviceIntro").textContent = apple
    ? "Set up once in Safari. After that, launch each audit from Instagram’s website."
    : "Set up once in Firefox for Android. After that, launch each audit from Instagram’s website.";
  $("#deviceInstall").textContent = apple
    ? "Open the file below. On that page, open Userscripts from Safari’s extensions menu, review the code and tap Install. Allow access on the file page and Instagram when prompted."
    : "Open the file below in Firefox. Review the script and choose Install in Violentmonkey.";
  $("#sourceDetails").open = false;
  $("#copy").disabled = $("#select").disabled = true;
  $("#select").hidden = !desktop;
  source.textContent = "";
  $("#status").textContent = "Loading source…";
  const request = ++sourceRequest;
  try {
    const response = await fetch(desktop ? "./instagram-engagement-auditor.js" : $("#install").href, {cache:"no-store"});
    if (!response.ok) throw new Error();
    const code = await response.text();
    if (request !== sourceRequest) return;
    const prefix = desktop ? "(() => {" : "// ==UserScript==";
    if (!code.startsWith(prefix) || !code.trim().endsWith("})();")) throw new Error();
    source.textContent = code;
    $("#copy").disabled = $("#select").disabled = !desktop;
    $("#status").textContent = `V3.1 · ${format(code.length)} characters · Read-only`;
  } catch {
    if (request === sourceRequest) $("#status").textContent = "Could not load the source preview. Reopen this dialog to try again.";
  }
}
for (const b of $("#devices").children) b.onclick = () => showDevice(b.dataset.device);
$("#how").onclick = $("#get").onclick = () => {
  files.close();
  scanner.showModal();
  scanner.scrollTop = 0;
  if (!extensionMode) showDevice(device);
};
function selectSource() {
  $("#sourceDetails").open = true;
  const range = document.createRange();
  range.selectNodeContents(source);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
  $("#status").textContent = "Code selected. Press Ctrl+C or ⌘+C to copy.";
  $("pre").scrollIntoView({block:"nearest"});
}
$("#select").onclick = selectSource;
$("#copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(source.textContent);
    $("#status").textContent = "Copied. Paste into a new snippet on Instagram.";
  } catch { selectSource(); }
};
loadSample();
