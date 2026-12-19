export const SCANNER_CSS = `
:host { all: initial; }
*, *::before, *::after { box-sizing: border-box; }
[hidden] { display:none !important; }
.app {
  --base:#0e1017; --panel:#181c26; --line:#343b4b; --muted:#b8c1d1; --accent:#b5b2ff;
  --side:clamp(12px, 3vw, 32px); --gap:clamp(12px, 2vw, 24px);
  position:fixed; inset:0; z-index:2147483647; width:100%; height:100%; height:100dvh;
  max-width:none; max-height:none; margin:0; padding:0; border:none; overflow:auto;
  overscroll-behavior:contain; scroll-padding:calc(78px + env(safe-area-inset-top)) 0 28px;
  font:15px/1.45 -apple-system,BlinkMacSystemFont,system-ui,sans-serif; font-variant-numeric:tabular-nums;
  -webkit-text-size-adjust:100%; color-scheme:dark; color:#fafbff; background:var(--base);
  text-align:left; overflow-wrap:anywhere; direction:ltr;
}
.app::backdrop { background:var(--base); }
.shell {
  max-width:1180px; margin:auto;
  padding-left:max(var(--side),env(safe-area-inset-left)); padding-right:max(var(--side),env(safe-area-inset-right));
}
button, a, label, summary, select { cursor:pointer; touch-action:manipulation; }
button, input:not([type=checkbox]), select {
  color:inherit; border-radius:12px; background:#252b3a; border:1px solid #40495e;
  min-height:44px; max-width:100%; padding:9px 14px; font:inherit;
}
button { font-weight:600; text-align:center; }
input:not([type=checkbox]), select { font-size:16px; background:#10141e; min-width:0; }
input:not([type=checkbox]) { display:block; width:100%; }
.check { display:inline-flex; align-items:center; gap:8px; min-height:44px; }
input[type=checkbox] { width:20px; height:20px; margin:0; accent-color:var(--accent); }
button.primary, .pill[aria-pressed=true] { background:var(--accent); border-color:transparent; color:#15112b; }
button.danger { color:#ffc2c0; background:#42252e; border-color:#804250; }
button:disabled, select:disabled { opacity:.55; cursor:default; }
button:enabled:active { filter:brightness(.85); }
@media (hover:hover) { button:enabled:hover { border-color:#d4d2ff; } }
:focus-visible { outline:3px solid #f2cb85; outline-offset:2px; }
a { color:#d2cfff; font-weight:650; display:inline-flex; align-items:center; min-height:44px; text-underline-offset:3px; }
h1,h2,h3,p,ul { margin:0; }
h1 { font-size:clamp(27px,4vw,42px); line-height:1.1; letter-spacing:-.035em; text-wrap:balance; }
h2 { font-size:clamp(21px,2.6vw,26px); line-height:1.2; letter-spacing:-.02em; }
h3 { font-size:17px; margin-top:12px; }
small,p,li,.count,footer { color:var(--muted); }
small { display:block; font-size:13px; }
p { max-width:76ch; }
ul { padding-left:18px; max-height:220px; overflow:auto; }
details { border-block:1px solid var(--line); }
details[open] { padding-bottom:14px; }
details p { margin-top:10px; }
summary { min-height:44px; padding:12px 0; color:#dedcff; font-weight:600; }
progress { display:block; width:100%; height:12px; accent-color:var(--accent); margin:12px 0 6px; }
.split,.actions,.toolbar,footer { display:flex; flex-wrap:wrap; align-items:center; gap:10px; }
.split,footer { justify-content:space-between; }
.topbar { position:sticky; top:0; z-index:1; background:var(--base); border-bottom:1px solid var(--line); padding:calc(10px + env(safe-area-inset-top)) 0 10px; }
.brand,.topbar .shell { display:flex; align-items:center; gap:10px; }
.brand { margin-right:auto; line-height:1.25; font-weight:700; }
.topbar button { flex:none; white-space:nowrap; }
.mark,.avatar { display:grid; place-items:center; width:38px; height:38px; flex:none; border-radius:12px; font-weight:800; }
.mark { display:flex; justify-content:center; align-items:flex-end; gap:4px; padding-bottom:10px; background:linear-gradient(135deg,#6445ef,#ad40dc 53%,#ff7b5c); }
.mark::before,.mark i,.mark::after { content:""; width:3.5px; border-radius:4px; height:10px; background:white; }
.mark i { height:19px; }
.mark::after { height:14px; }
.eyebrow { display:block; text-transform:uppercase; font-size:12px; font-weight:750; color:var(--accent); letter-spacing:.12em; }
.panel { background:var(--panel); padding:var(--gap); margin-top:var(--gap); border-radius:20px; border:1px solid var(--line); }
.panel > * + * { margin-top:14px; }
.panel > .eyebrow + * { margin-top:6px; }
.panel > .actions:empty, #ratio-progress:empty { display:none; }
.hero { background:linear-gradient(115deg,#23233c,var(--panel) 80%); }
.presets,.fields,.stats,.post { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; }
.presets { grid-template-columns:repeat(3,minmax(0,1fr)); margin:24px 0; }
.preset { display:flex; flex-direction:column; gap:10px; background:#121520; border:1px solid var(--line); border-radius:16px; padding:var(--gap); }
.preset p { flex:1; }
.preset.recommended { border-color:var(--accent); }
.fields { margin:12px 0; }
.fields input { margin-top:5px; }
.stats, .post { grid-template-columns:repeat(4,minmax(0,1fr)); }
.stats { gap:8px; margin-top:12px; }
.stat span { display:block; color:var(--muted); font-size:13px; }
.stats .stat { background:#10141e; border-radius:12px; padding:12px; }
.stats b { font-size:clamp(18px,2vw,24px); }
.filters { display:flex; gap:8px; overflow-x:auto; overscroll-behavior-x:contain; padding:6px; margin-inline:-6px; }
.pill { flex:none; border-radius:100px; }
.pill b { margin-left:5px; opacity:.82; }
.toolbar #search { flex:1 1 250px; }
.sort { display:flex; gap:8px; }
.sort select { min-width:0; flex:1; }
.sort button,[data-action=expand] { min-width:44px; font-size:20px; padding:0 8px; }
.account,.post { background:#10141e; border:1px solid var(--line); border-radius:15px; padding:12px; }
.account + .account,.post + .post { margin-top:8px; }
.account-main { display:grid; align-items:center; grid-template-columns:1.2fr 1fr 1fr auto; gap:12px; }
.identity { display:flex; align-items:center; gap:10px; min-width:0; }
.identity > div,.sort { min-width:0; }
.avatar { background:#302e50; color:#dedcff; border-radius:50%; }
.chip { justify-self:start; padding:4px 9px; border-radius:10px; font-size:13px; font-weight:650; background:#303644; color:#e1e6ed; }
.chip.danger { background:#3d2531; color:#ffb5bc; }
.chip.positive { background:#103632; color:#91ebd5; }
.chip.warning { background:#403324; color:#ffda9d; }
.warning { color:#ffda9d; }
.numbers { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:6px; }
.account-detail { margin-top:12px; border-top:1px solid var(--line); }
.account-detail .stat { background:var(--panel); }
.account-detail b { font-size:16px; }
.account-detail p { margin-top:10px; }
.post { align-items:center; }
footer { font-size:13px; padding:20px 0 calc(40px + env(safe-area-inset-bottom)); }
.toast { position:fixed; z-index:3; bottom:calc(12px + env(safe-area-inset-bottom)); left:50%; transform:translateX(-50%); width:min(88%,520px); background:#e5e4ff; color:#141526; border-radius:12px; padding:14px; text-align:center; box-shadow:0 6px 28px #0005; pointer-events:none; }
.toast:empty { display:none; }
.toast.error { background:#ffd0ce; }
@media (max-width:900px) {
  .account-main { grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto; gap:8px; }
  .chip { grid-row:2; grid-column:1 / -1; }
  .post { grid-template-columns:repeat(2,minmax(0,1fr)); }
}
@media (max-width:720px) {
  .presets,.fields { grid-template-columns:minmax(0,1fr); }
  .stats { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .stats .stat { padding:10px; }
  .topbar .shell { gap:7px; }
  .topbar button { padding-inline:10px; }
  .brand { font-size:14px; }
  .brand small,.wide { display:none; }
  .toolbar #search,.sort { flex:1 1 100%; }
  .account-main { grid-template-columns:minmax(0,1fr) auto; }
  .numbers { grid-row:3; grid-column:1 / -1; }
  .identity { gap:8px; }
  .actions > button,.actions > select { flex:1 1 auto; }
  .actions > select { width:100%; }
  .panel { border-radius:16px; }
}
@media (max-width:430px) {
  .brand { gap:7px; }
  .topbar .shell { gap:5px; }
  .topbar button { font-size:14px; padding-inline:8px; }
}
@media (max-width:350px) {
  .mark { display:none; }
}
@media (max-height:500px) {
  .topbar { position:static; }
  .app { scroll-padding-top:12px; }
}
`;
