// Generates assets/generated/stats.svg from live GitHub data.
// Runs in GitHub Actions on a schedule (see .github/workflows/profile.yml).
// Needs GITHUB_TOKEN; USERNAME defaults to the repo owner.
import { mkdir, writeFile } from "node:fs/promises";

const USER = process.env.USERNAME || "alejandrolerma-dev";
const TOKEN = process.env.GITHUB_TOKEN;
if (!TOKEN) throw new Error("GITHUB_TOKEN is required");

async function gql(query, variables = {}) {
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${TOKEN}`, "Content-Type": "application/json", "User-Agent": "profile-cards" },
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (json.errors) throw new Error(JSON.stringify(json.errors));
  return json.data;
}

const base = await gql(
  `query($login:String!){ user(login:$login){ name createdAt followers{totalCount}
    repositories(ownerAffiliations:OWNER, privacy:PUBLIC){totalCount}
    contributionsCollection{ contributionYears } } }`,
  { login: USER }
);
const user = base.user;

// Pull every year's calendar so streaks/totals cover the whole history.
const days = [];
let commits = 0, prs = 0, reviews = 0, issues = 0;
for (const year of user.contributionsCollection.contributionYears) {
  const from = `${year}-01-01T00:00:00Z`;
  const to = `${year}-12-31T23:59:59Z`;
  const d = await gql(
    `query($login:String!,$from:DateTime!,$to:DateTime!){ user(login:$login){
      contributionsCollection(from:$from,to:$to){
        totalCommitContributions totalPullRequestContributions
        totalPullRequestReviewContributions totalIssueContributions restrictedContributionsCount
        contributionCalendar{ weeks{ contributionDays{ date contributionCount } } } } } }`,
    { login: USER, from, to }
  );
  const c = d.user.contributionsCollection;
  commits += c.totalCommitContributions + c.restrictedContributionsCount;
  prs += c.totalPullRequestContributions;
  reviews += c.totalPullRequestReviewContributions;
  issues += c.totalIssueContributions;
  for (const w of c.contributionCalendar.weeks) for (const day of w.contributionDays) days.push(day);
}

const today = new Date().toISOString().slice(0, 10);
const byDate = new Map();
for (const d of days) if (d.date <= today) byDate.set(d.date, d.contributionCount);
const sorted = [...byDate.entries()].sort((a, b) => a[0].localeCompare(b[0]));

const total = sorted.reduce((s, [, n]) => s + n, 0);
const thisYear = sorted.filter(([d]) => d.startsWith(today.slice(0, 4))).reduce((s, [, n]) => s + n, 0);

// Longest streak
let longest = 0, run = 0, longestEnd = null;
for (const [d, n] of sorted) {
  if (n > 0) { run++; if (run > longest) { longest = run; longestEnd = d; } } else run = 0;
}
// Current streak: today may still be empty without breaking it.
let current = 0;
for (let i = sorted.length - 1; i >= 0; i--) {
  const [d, n] = sorted[i];
  if (n > 0) current++;
  else if (d === today && current === 0) continue;
  else break;
}
const best = sorted.reduce((m, e) => (e[1] > m[1] ? e : m), ["", 0]);
// Weekly buckets for the last 26 weeks (newest last)
const WEEKS = 26;
const weeks = [];
for (let i = 0; i < WEEKS; i++) {
  const chunk = sorted.slice(Math.max(0, sorted.length - (WEEKS - i) * 7), sorted.length - (WEEKS - i - 1) * 7);
  weeks.push([chunk.length ? chunk[0][0] : "", chunk.reduce((s, [, n]) => s + n, 0)]);
}
const last30 = weeks;
const last30Total = weeks.reduce((s, [, n]) => s + n, 0);
const activeDays = sorted.filter(([, n]) => n > 0).length;

// ---------- render ----------
const W = 900, H = 330;
const C = { bg: "#0b0f14", panel: "#0f161d", line: "#1f2a35", text: "#e6edf3", dim: "#7d8b99", accent: "#3b82f6", accent2: "#60a5fa" };
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
const fmt = (n) => n.toLocaleString("en-US");
const fmtDate = (iso) => (iso ? new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "—");
const font = `font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"`;

const tiles = [
  { label: "total contributions", value: fmt(total), sub: `since ${new Date(user.createdAt).getUTCFullYear()}` },
  { label: "current streak", value: `${current}d`, sub: current ? "keep it alive" : "start one today", hot: current > 0 },
  { label: "longest streak", value: `${longest}d`, sub: longestEnd ? `ended ${fmtDate(longestEnd)}` : "—" },
  { label: `in ${today.slice(0, 4)}`, value: fmt(thisYear), sub: `${activeDays} active days` },
];
const tileW = 196, tileGap = 12, tileX0 = 24, tileY = 62;
const tilesSvg = tiles.map((t, i) => {
  const x = tileX0 + i * (tileW + tileGap);
  return `<g class="fade" style="animation-delay:${0.1 + i * 0.12}s">
    <rect x="${x}" y="${tileY}" width="${tileW}" height="96" rx="10" fill="${C.panel}" stroke="${t.hot ? C.accent : C.line}"/>
    <text x="${x + 16}" y="${tileY + 26}" fill="${C.dim}" font-size="11" letter-spacing="1" ${font}>${esc(t.label.toUpperCase())}</text>
    <text x="${x + 16}" y="${tileY + 62}" fill="${t.hot ? C.accent2 : C.text}" font-size="30" font-weight="700" ${font}>${esc(t.value)}</text>
    <text x="${x + 16}" y="${tileY + 82}" fill="${C.dim}" font-size="11" ${font}>${esc(t.sub)}</text>
    ${t.hot ? `<circle cx="${x + tileW - 18}" cy="${tileY + 22}" r="4" fill="${C.accent}" class="pulse"/>` : ""}
  </g>`;
}).join("");

// 30-day bar chart
const chartX = 24, chartY = 182, chartW = 560, chartH = 92;
const max = Math.max(1, ...last30.map(([, n]) => n));
const bw = chartW / last30.length;
const bars = last30.map(([d, n], i) => {
  const h = n ? Math.max(4, (n / max) * (chartH - 18)) : 2;
  const x = chartX + i * bw + 2, y = chartY + chartH - h;
  return `<rect class="bar" style="animation-delay:${0.4 + i * 0.025}s" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(bw - 4).toFixed(1)}" height="${h.toFixed(1)}" rx="2" fill="${n ? C.accent : C.line}" opacity="${n ? (0.45 + 0.55 * (n / max)).toFixed(2) : 1}"><title>week of ${d}: ${n}</title></rect>`;
}).join("");

const side = [
  ["commits", fmt(commits)],
  ["pull requests", fmt(prs)],
  ["code reviews", fmt(reviews)],
  ["issues", fmt(issues)],
  ["best day", best[1] ? `${best[1]} · ${fmtDate(best[0])}` : "—"],
  ["public repos", fmt(user.repositories.totalCount)],
];
const sideX = 612, sideY = 182;
const sideSvg = side.map(([k, v], i) => `<g class="fade" style="animation-delay:${0.6 + i * 0.08}s">
  <text x="${sideX}" y="${sideY + 12 + i * 17}" fill="${C.dim}" font-size="12" ${font}>${esc(k)}</text>
  <text x="${W - 24}" y="${sideY + 12 + i * 17}" fill="${C.text}" font-size="12" font-weight="700" text-anchor="end" ${font}>${esc(v)}</text></g>`).join("");

const stamp = new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="GitHub activity for ${esc(USER)}: ${total} contributions, ${current} day current streak">
<style>
.fade{opacity:0;animation:fade .6s ease-out forwards}
.bar{transform-box:fill-box;transform-origin:bottom;transform:scaleY(0);animation:grow .7s cubic-bezier(.2,.8,.2,1) forwards}
.pulse{animation:pulse 1.6s ease-in-out infinite}
@keyframes fade{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes grow{to{transform:scaleY(1)}}
@keyframes pulse{0%,100%{opacity:1}50%{opacity:.25}}
@media (prefers-reduced-motion:reduce){.fade,.bar{animation:none;opacity:1;transform:none}.pulse{animation:none}}
</style>
<rect width="${W}" height="${H}" rx="14" fill="${C.bg}" stroke="${C.line}"/>
<circle cx="28" cy="28" r="5" fill="#ff5f57"/><circle cx="46" cy="28" r="5" fill="#febc2e"/><circle cx="64" cy="28" r="5" fill="#28c840"/>
<text x="86" y="32" fill="${C.dim}" font-size="12" ${font}>~/${esc(USER)} <tspan fill="${C.accent}">$</tspan> <tspan fill="${C.text}">git activity --live</tspan></text>
<circle cx="${W - 138}" cy="28" r="4" fill="${C.accent}" class="pulse"/>
<text x="${W - 24}" y="32" fill="${C.dim}" font-size="11" text-anchor="end" ${font}>LIVE · auto-sync</text>
${tilesSvg}
<text x="${chartX}" y="${chartY - 6}" fill="${C.dim}" font-size="11" letter-spacing="1" ${font}>LAST 26 WEEKS · <tspan fill="${C.text}">${fmt(last30Total)}</tspan> CONTRIBUTIONS</text>
<line x1="${chartX}" y1="${chartY + chartH}" x2="${chartX + chartW}" y2="${chartY + chartH}" stroke="${C.line}"/>
${bars}
<line x1="${sideX - 14}" y1="${chartY - 16}" x2="${sideX - 14}" y2="${chartY + chartH}" stroke="${C.line}"/>
${sideSvg}
<text x="24" y="${H - 16}" fill="${C.dim}" font-size="10" ${font}>synced ${stamp} · regenerated every 6h by GitHub Actions</text>
</svg>`;

await mkdir("assets/generated", { recursive: true });
await writeFile("assets/generated/stats.svg", svg);
console.log(`stats.svg: total=${total} current=${current} longest=${longest} year=${thisYear}`);
