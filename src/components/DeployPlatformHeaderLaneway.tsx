'use client'
import {createPortal} from 'react-dom'
import {useState} from 'react'
import {PublicSearch} from './search/PublicSearch'
import { useLayoutEffect, useRef } from 'react'
import { trackNexoraMarketingEvent } from '../lib/nexoraFunnelTracking'


const FONTS = ["https://fonts.googleapis.com/css2?family=Schibsted+Grotesk:wght@500;600;700;800&family=Instrument+Sans:wght@400;500;600&family=JetBrains+Mono:wght@400;500;600&display=swap"]

const CSS = String.raw`
.hd-laneway { position: relative; isolation: isolate; min-height: 100vh; }
.hd-laneway {
  --night: #13142b;
  --ink: #181a35;
  --ink-2: #4b4d6b;
  --ink-3: #8b8ca6;
  --paper: #fdfbf8;
  --paper-2: #f4f0ea;
  --line: #e7e1d8;
  --amber: #ffb547;
  --amber-deep: #e9822f;
  --go: #3ddc97;
  --rose: #ee9a9a;
  --lav: #8e7cc0;
  --display: 'Schibsted Grotesk', system-ui, sans-serif;
  --sans: 'Instrument Sans', system-ui, sans-serif;
  --mono: 'JetBrains Mono', ui-monospace, monospace;
  --ease: cubic-bezier(0.22, 1, 0.36, 1);
  --io: cubic-bezier(0.65, 0, 0.35, 1);
}
.hd-laneway, .hd-laneway * { box-sizing: border-box; margin: 0; padding: 0; }
.hd-laneway { -webkit-text-size-adjust: 100%; }
.hd-laneway {
  background: var(--night);
  color: #fff;
  font-family: var(--sans);
  -webkit-font-smoothing: antialiased;
  overflow-x: clip;
}
.hd-laneway a { color: inherit; text-decoration: none; }
.hd-laneway button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; }
.hd-laneway code, .hd-laneway pre, .hd-laneway kbd { font-family: var(--mono); }
.hd-laneway .laneway { position: relative; }
.hd-laneway .stage { position: relative; min-height: 100vh; min-height: 100svh; padding-bottom: 96px; }
.hd-laneway .sky-wrap {
  position: absolute; inset: 0 0 auto; height: 100vh; height: 100svh;
  overflow: hidden; pointer-events: none; background: #292d59;
}
.hd-laneway .salon-photo { display: block; width: 100%; height: 100%; object-fit: cover; object-position: 50% 54%; }
.hd-laneway .sky-wrap::after {
  content: ""; position: absolute; inset: 0;
  background:
    radial-gradient(ellipse 65% 52% at 50% 34%, rgba(20,15,41,.55), transparent),
    linear-gradient(180deg, rgba(17,15,36,.84), rgba(32,24,54,.58) 40%, rgba(39,26,53,.44) 65%, var(--night));
}
.hd-laneway .nav-layer { position: fixed; top: 0; right: 0; left: 0; height: 0; z-index: 40; pointer-events: none; }
.hd-laneway .nav {
  position: fixed; top: 14px; left: 50%; width: min(1192px, calc(100% - 48px)); max-width: 1192px;
  margin: 0; transform: translateX(-50%); pointer-events: auto;
  height: 60px; padding: 0 9px 0 18px;
  display: grid; grid-template-columns: max-content max-content max-content; justify-content: space-between; align-items: center; gap: 16px;
  border-radius: 16px;
  background: linear-gradient(180deg, rgba(34, 35, 64, 0.58), rgba(18, 19, 40, 0.58));
  backdrop-filter: blur(16px) saturate(1.15); -webkit-backdrop-filter: blur(16px) saturate(1.15);
  box-shadow: inset 0 1px 0 rgba(255,255,255,0.12), 0 0 0 1px rgba(255,255,255,0.07), 0 22px 44px -26px rgba(0,0,0,0.75);
  transition: background 0.4s;
}
.hd-laneway .nav::after {
  content: ''; position: absolute; left: 20px; right: 20px; bottom: 0; height: 1px; pointer-events: none;
  background: repeating-linear-gradient(90deg, rgba(255,181,71,0.45) 0 10px, transparent 10px 20px);
}
.hd-laneway .nav.is-solid { background: linear-gradient(180deg, rgba(30, 31, 58, 0.92), rgba(18, 19, 40, 0.92)); }
.hd-laneway .nav-l { display: flex; align-items: center; gap: 14px; justify-self: start; }
.hd-laneway .logo { display: inline-flex; align-items: center; gap: 9px; }
.hd-laneway .logo-mark { width: 30px; height: 30px; overflow: visible; }
.hd-laneway .logo-mark .lt { fill: var(--amber); }
.hd-laneway .logo-mark .lr { stroke: var(--ink); stroke-width: 5.2; stroke-linecap: round; }
.hd-laneway .logo-mark .ld { stroke: var(--amber); stroke-width: 1.1; stroke-linecap: round; stroke-dasharray: 1.4 2.4; }
.hd-laneway .logo:hover .ld { animation: hd-laneway-dashRun 0.5s linear infinite; }
@keyframes hd-laneway-dashRun { to { stroke-dashoffset: -3.8; } }
.hd-laneway .logo-word { font: 700 22px/1 var(--display); letter-spacing: -0.045em; color: #fff; }
.hd-laneway .logo-word b { font-weight: 500; color: rgba(255,255,255,0.6); }
.hd-laneway .dot { width: 7px; height: 7px; border-radius: 50%; background: var(--go); box-shadow: 0 0 0 3px rgba(61,220,151,0.16); flex: none; }
.hd-laneway .rail { position: relative; display: flex; height: 60px; align-items: stretch; }
.hd-laneway .rail a { position: relative; z-index: 1; padding: 0 14px; display: grid; place-items: center; font-size: 14.5px; font-weight: 500; color: rgba(255,255,255,0.74); transition: color 0.25s; }
.hd-laneway .rail a.is-hot { color: #fff; }
.hd-laneway .rail-chip {   
  position: absolute; bottom: 14px; height: 2px; left: 0; width: 0; opacity: 0;
  background: repeating-linear-gradient(90deg, var(--amber) 0 7px, transparent 7px 12px);
  animation: hd-laneway-laneRun 0.7s linear infinite;
  transition: left 0.35s var(--ease), width 0.35s var(--ease), opacity 0.25s;
}
@keyframes hd-laneway-laneRun { to { background-position: 12px 0; } }
.hd-laneway .actions { justify-self: end; display: flex; align-items: center; gap: 8px; }
.hd-laneway .header-whatsapp { height: 36px; padding: 0 9px; display: inline-flex; align-items: center; border-radius: 9px; color: rgba(255,255,255,0.84); font-size: 12px; font-weight: 600; white-space: nowrap; }
.hd-laneway .header-whatsapp:hover { color: #fff; background: rgba(255,255,255,0.1); }
.hd-laneway .header-whatsapp:focus-visible { outline: 3px solid var(--amber); outline-offset: 2px; }
.hd-laneway .signin { height: 40px; padding: 0 12px; display: inline-flex; align-items: center; font-size: 14.5px; font-weight: 500; color: rgba(255,255,255,0.82); transition: color 0.25s; }
.hd-laneway .signin:hover { color: #fff; }
.hd-laneway .burger { display: none; width: 44px; height: 44px; border-radius: 10px; background: rgba(255,255,255,0.1); position: relative; }
.hd-laneway .burger span { position: absolute; left: 12px; right: 12px; height: 2px; background: #fff; border-radius: 2px; transition: top 0.2s, transform 0.2s, opacity 0.2s; }
.hd-laneway .burger span:nth-child(1) { top: 15px; }
.hd-laneway .burger span:nth-child(2) { top: 21px; }
.hd-laneway .burger span:nth-child(3) { top: 27px; }
.hd-laneway .burger[aria-expanded="true"] span:nth-child(1) { top: 21px; transform: rotate(45deg); }
.hd-laneway .burger[aria-expanded="true"] span:nth-child(2) { opacity: 0; }
.hd-laneway .burger[aria-expanded="true"] span:nth-child(3) { top: 21px; transform: rotate(-45deg); }
.hd-laneway .burger:focus-visible { outline: 3px solid var(--amber); outline-offset: 3px; }
.hd-laneway .mobile-menu--noscript { display: none; }
.hd-laneway .sbtn {
  --tip: 13px;
  position: relative; display: inline-flex; align-items: center; gap: 10px;
  height: 40px; padding: 0 calc(var(--tip) + 13px) 0 16px;
  border-radius: 10px 0 0 10px;
  clip-path: polygon(0 0, calc(100% - var(--tip)) 0, 100% 50%, calc(100% - var(--tip)) 100%, 0 100%);
  font-weight: 600; font-size: 14.5px; letter-spacing: -0.01em; white-space: nowrap;
  transition: padding 0.4s var(--ease), background 0.3s, color 0.3s, filter 0.2s;
}
.hd-laneway .sbtn:hover { padding-right: calc(var(--tip) + 19px); }
.hd-laneway .sbtn:active { filter: brightness(0.93); }
.hd-laneway .chev { position: relative; width: 13px; height: 10px; display: inline-block; flex: none; }
.hd-laneway .chev::before, .hd-laneway .chev::after {
  content: ''; position: absolute; top: 2px; width: 5px; height: 5px;
  border-top: 2px solid currentColor; border-right: 2px solid currentColor; transform: rotate(45deg);
  transition: transform 0.4s var(--ease), opacity 0.3s;
}
.hd-laneway .chev::before { left: 0; opacity: 0.4; }
.hd-laneway .chev::after { left: 5px; }
.hd-laneway .sbtn:hover .chev::before { transform: translateX(4px) rotate(45deg); opacity: 1; }
.hd-laneway .sbtn:hover .chev::after { transform: translateX(7px) rotate(45deg); }
.hd-laneway .sbtn-amber { background: linear-gradient(180deg, #ffc566, #ffaa38); color: var(--ink); box-shadow: inset 0 1px 0 rgba(255,255,255,0.55), inset 0 -2px 0 rgba(160, 82, 10, 0.28); }
.hd-laneway .sbtn-amber:hover { background: linear-gradient(180deg, #ffcd78, #ffb347); }
.hd-laneway .sbtn-ink { background: linear-gradient(180deg, #282b55, #181a35); color: #fff; box-shadow: inset 0 1px 0 rgba(255,255,255,0.12); }
.hd-laneway .sbtn-ink .chev { color: var(--amber); }
.hd-laneway .hero { position: relative; z-index: 5; max-width: 1200px; margin: 0 auto; padding: 140px 24px 0; text-align: center; }
.hd-laneway .title {
  margin-top: 0; color: #fff;
  font: 700 clamp(44px, 5.6vw, 84px)/0.98 var(--display); letter-spacing: -0.042em;
  text-shadow: 0 2px 30px rgba(20, 16, 40, 0.4);
}
.hd-laneway .title .t-soft, .hd-laneway .title .t-strong { display: block; }
.hd-laneway .title .t-soft { color: rgba(255, 255, 255, 0.74); }
.hd-laneway .title .t-strong { color: #fff; }
.hd-laneway .sub { margin: 20px auto 0; max-width: 620px; font-size: 18px; line-height: 1.5; color: rgba(255,255,255,0.92); text-wrap: balance; text-shadow: 0 1px 18px rgba(28, 20, 64, 0.45); }
.hd-laneway .cmd {
  position: relative; margin: 32px auto 0; max-width: 600px; text-align: left;
  background: var(--paper); color: var(--ink); border-radius: 18px;
  box-shadow: 0 0 0 5px rgba(255, 255, 255, 0.32), 0 30px 60px -28px rgba(30, 14, 50, 0.7);
  transition: box-shadow 0.3s ease-in-out;
}
.hd-laneway .cmd:focus-within { box-shadow: 0 0 0 5px rgba(255, 181, 71, 0.55), 0 30px 60px -28px rgba(30, 14, 50, 0.7); }
.hd-laneway .cmd-top { display: flex; gap: 12px; padding: 18px 20px 6px; }
.hd-laneway .prompt { font: 600 16px/24px var(--mono); color: var(--amber-deep); }
.hd-laneway .cmd-field { position: relative; flex: 1; }
.hd-laneway .cmd textarea {
  display: block; width: 100%; resize: none; border: 0; outline: 0; background: none;
  font: 500 15.5px/24px var(--mono); color: var(--ink); height: 52px;
}
.hd-laneway .ph { position: absolute; left: 0; top: 0; font: 500 15.5px/24px var(--mono); color: var(--ink-3); pointer-events: none; white-space: pre-wrap; }
.hd-laneway .ph::after { content: ''; display: inline-block; width: 8px; height: 17px; margin-left: 2px; vertical-align: -3px; background: var(--amber-deep); animation: hd-laneway-blink 1.05s steps(1) infinite; }
.hd-laneway .cmd.has-text .ph { display: none; }
@keyframes hd-laneway-blink { 50% { opacity: 0; } }
.hd-laneway .cmd-bar { display: flex; align-items: center; gap: 10px; padding: 8px 10px 10px 12px; }
.hd-laneway .repo {
  height: 34px; padding: 0 10px; display: inline-flex; align-items: center; gap: 7px; border-radius: 9px;
  font: 500 13px/1 var(--mono); color: var(--ink-2); background: var(--paper-2); box-shadow: inset 0 0 0 1px var(--line);
  transition: background 0.3s ease-in-out;
}
.hd-laneway .repo:hover { background: #ece6dd; }
.hd-laneway .repo svg { width: 14px; height: 14px; fill: none; stroke: var(--ink-2); stroke-width: 1.4; }
.hd-laneway .repo svg circle { fill: var(--paper); }
.hd-laneway .repo i { font-style: normal; font-size: 12px; color: var(--ink-3); }
.hd-laneway .hint { margin-left: auto; font-size: 12.5px; color: var(--ink-3); }
.hd-laneway .hint kbd { display: inline-grid; place-items: center; min-width: 22px; height: 20px; padding: 0 5px; border-radius: 5px; background: var(--paper-2); box-shadow: inset 0 -1px 0 var(--line), inset 0 0 0 1px var(--line); font-size: 12px; color: var(--ink-2); margin-right: 3px; }
.hd-laneway .go { height: 40px; }
.hd-laneway .cmd.is-shipping .go { background: linear-gradient(180deg, #5ce8aa, #2fcf88); }
.hd-laneway .tour { position: relative; z-index: 5; max-width: 1250px; margin: 64px auto 0; padding: 0 24px; }
.hd-laneway .tabs {
  display: grid; grid-template-columns: repeat(6, 1fr); gap: 4px; padding: 6px;
  border-radius: 18px 18px 0 0;
  background: rgba(20, 21, 44, 0.42); box-shadow: inset 0 0 0 1px rgba(255,255,255,0.14);
  backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
}
.hd-laneway .tab {
  position: relative; height: 42px; border-radius: 11px; font-weight: 600; font-size: 15px; color: rgba(255,255,255,0.74);
  overflow: hidden; transition: background 0.3s ease-in-out, color 0.3s ease-in-out;
}
.hd-laneway .tab:hover { color: #fff; background: rgba(255,255,255,0.08); }
.hd-laneway .tab.is-on { background: var(--paper); color: var(--ink); }
.hd-laneway .tab-bar { position: absolute; left: 14px; right: 14px; bottom: 5px; height: 2px; border-radius: 2px; background: repeating-linear-gradient(90deg, var(--amber-deep) 0 6px, transparent 6px 10px); transform: scaleX(0); transform-origin: left; opacity: 0; }
.hd-laneway .tab.is-on .tab-bar { opacity: 1; }
.hd-laneway .panels {
  position: relative; color: var(--ink); border-radius: 0 0 22px 22px; min-height: 470px;
  background-color: var(--paper);
  background-image: linear-gradient(rgba(24,26,53,0.035) 1px, transparent 1px), linear-gradient(90deg, rgba(24,26,53,0.035) 1px, transparent 1px);
  background-size: 28px 28px;
  box-shadow: 0 40px 80px -40px rgba(0,0,0,0.6);
}
.hd-laneway .panel { display: none; grid-template-columns: minmax(0, 0.7fr) minmax(0, 1.3fr); gap: 48px; padding: 44px 40px 44px 48px; align-items: start; }
.hd-laneway .p-copy { padding-top: 22px; }
.hd-laneway .panel.is-on { display: grid; animation: hd-laneway-panelIn 0.5s var(--ease); }
@keyframes hd-laneway-panelIn { from { opacity: 0; transform: translateY(8px); } }
.hd-laneway .p-kicker { display: block; margin-bottom: 14px; font: 600 12px/1 var(--mono); letter-spacing: 0.08em; text-transform: uppercase; color: var(--amber-deep); }
.hd-laneway .p-copy h2 { color: var(--ink); font: 700 32px/1.08 var(--display); letter-spacing: -0.035em; }
.hd-laneway .p-copy ul { list-style: none; margin-top: 22px; display: grid; gap: 13px; }
.hd-laneway .p-copy li { position: relative; padding-left: 26px; font-size: 16px; line-height: 1.45; color: var(--ink-2); }
.hd-laneway .p-copy li::before { content: ''; position: absolute; left: 4px; top: 4px; width: 12px; height: 14px; border-left: 2.5px dashed var(--amber-deep); transform: skewX(-12deg); }
.hd-laneway .p-btn { margin-top: 28px; }
.hd-laneway .win {
  background: #14152c; color: #e6e5f3; border-radius: 16px; overflow: hidden; font-size: 13px;
  box-shadow: 0 0 0 1px #0d0e20, 0 34px 64px -32px rgba(20, 16, 50, 0.6), inset 0 1px 0 rgba(255,255,255,0.06);
}
.hd-laneway .win code { font-family: var(--mono); }
.hd-laneway .win-bar { height: 42px; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 0 12px 0 16px; border-bottom: 1px solid rgba(255,255,255,0.07); background: rgba(255,255,255,0.025); }
.hd-laneway .crumb { font: 500 12.5px/1 var(--mono); color: #8b8aa8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hd-laneway .crumb s { text-decoration: none; color: #4d4c6b; margin: 0 3px; }
.hd-laneway .crumb b { color: #fff; font-weight: 500; }
.hd-laneway .env { display: inline-flex; align-items: center; gap: 7px; font: 500 12px/1 var(--mono); color: #c9c8e0; padding: 6px 9px; border-radius: 7px; background: rgba(255,255,255,0.05); white-space: nowrap; }
.hd-laneway .win-body { padding: 16px; min-height: 452px; }
.hd-laneway .pv-head { display: flex; align-items: center; gap: 12px; }
.hd-laneway .av { width: 34px; height: 34px; border-radius: 10px; display: grid; place-items: center; flex: none; font: 600 12px/1 var(--sans); color: #fff; background: linear-gradient(140deg, hsl(var(--hue) 80% 62%), hsl(var(--hue) 70% 46%)); }
.hd-laneway .pv-txt { min-width: 0; flex: 1; }
.hd-laneway .pv-title { font-weight: 600; font-size: 14.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hd-laneway .pr-num { font: 600 13px var(--mono); color: var(--amber); }
.hd-laneway .pv-meta { margin-top: 5px; display: flex; align-items: center; gap: 6px; color: #8b8aa8; font-size: 12px; white-space: nowrap; overflow: hidden; }
.hd-laneway .pv-meta code { padding: 2px 6px; border-radius: 5px; background: rgba(255,255,255,0.07); color: #d8d7ee; font-size: 12px; }
.hd-laneway .pv-meta .sep { color: #4d4c6b; }
.hd-laneway .pill { font: 600 12px/1 var(--mono); padding: 6px 10px; border-radius: 99px; flex: none; }
.hd-laneway .pill.ok { background: rgba(61,220,151,0.14); color: var(--go); }
.hd-laneway .pv-grid { display: grid; grid-template-columns: minmax(0, 1fr) 148px; gap: 12px; margin-top: 14px; }
.hd-laneway .browser { border-radius: 10px; overflow: hidden; background: #f4efe8; box-shadow: 0 0 0 1px rgba(255,255,255,0.08); }
.hd-laneway .b-bar { height: 32px; display: flex; align-items: center; gap: 7px; padding: 0 5px 0 10px; background: #23244a; }
.hd-laneway .b-bar svg { width: 11px; height: 11px; flex: none; fill: none; stroke: var(--go); stroke-width: 1.3; }
.hd-laneway .b-url { flex: 1; font: 500 12px/1 var(--mono); color: #e6e5f3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hd-laneway .open { padding: 6px 9px; border-radius: 6px; background: var(--go); color: #0f2a1e; font-weight: 600; font-size: 12px; line-height: 1; }
.hd-laneway .shop { color: #2b2622; padding: 10px 12px 12px; font-size: 12px; }
.hd-laneway .shop-nav { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding-bottom: 8px; border-bottom: 1px solid #e3dbcf; }
.hd-laneway .shop-nav b { margin-right: auto; font: 800 12px/1 var(--display); letter-spacing: 0.14em; }
.hd-laneway .shop-nav span { color: #7a7066; }
.hd-laneway .shop-nav .bag { color: #2b2622; font-weight: 600; }
.hd-laneway .shop-main { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; margin-top: 10px; }
.hd-laneway .shop-prod { position: relative; overflow: hidden; display: grid; align-content: end; gap: 1px; min-height: 124px; padding: 9px; border-radius: 8px; background: radial-gradient(circle at 50% 38%, #f3e7d6, #dcc6aa 75%); }
.hd-laneway .shop-prod span { font-weight: 600; font-size: 12px; }
.hd-laneway .shop-prod em { font-style: normal; color: #7a7066; }
.hd-laneway .shoe { position: absolute; left: 16%; top: 24%; width: 68%; height: 30%; border-radius: 46% 64% 16% 20% / 70% 78% 24% 24%; background: linear-gradient(170deg, #3a4a60, #263245); box-shadow: 0 6px 0 -1px #f7f2ea, 0 9px 8px -2px rgba(60, 40, 20, 0.35); transform: rotate(-6deg); }
.hd-laneway .shoe::after { content: ''; position: absolute; left: 38%; top: 18%; width: 30%; height: 24%; border-radius: 3px; background: repeating-linear-gradient(90deg, #ffb547 0 2px, transparent 2px 5px); }
.hd-laneway .shop-pay { display: grid; gap: 6px; align-content: start; padding: 9px; border-radius: 8px; background: #fff; box-shadow: 0 1px 0 #e3dbcf; }
.hd-laneway .shop-pay b { font-size: 12px; }
.hd-laneway .shop-pay label { display: grid; gap: 2px; font-size: 12px; letter-spacing: 0.06em; text-transform: uppercase; color: #8a8076; }
.hd-laneway .shop-pay label span { min-width: 0; overflow-wrap: anywhere; padding: 4px 6px; border-radius: 5px; box-shadow: inset 0 0 0 1px #e3dbcf; font-size: 12px; letter-spacing: 0; text-transform: none; color: #2b2622; }
.hd-laneway .shop-pay i { margin-top: 2px; padding: 6px; border-radius: 6px; background: #2b2622; color: #fff; font-style: normal; font-weight: 600; font-size: 12px; text-align: center; }
.hd-laneway .checks { display: grid; gap: 8px; align-content: start; }
.hd-laneway .ck { display: grid; grid-template-columns: 16px 1fr auto; align-items: center; gap: 8px; padding: 10px; border-radius: 9px; background: rgba(255,255,255,0.04); font-size: 12.5px; }
.hd-laneway .ck b { position: relative; width: 16px; height: 16px; border-radius: 50%; background: rgba(61,220,151,0.16); }
.hd-laneway .ck b::after { content: ''; position: absolute; left: 5.5px; top: 3.5px; width: 3.5px; height: 7px; border: solid var(--go); border-width: 0 1.8px 1.8px 0; transform: rotate(45deg); }
.hd-laneway .ck em { font: 400 12px var(--mono); font-style: normal; color: #8b8aa8; }
.hd-laneway .log { list-style: none; margin-top: 12px; padding: 10px 12px; border-radius: 9px; background: rgba(0,0,0,0.25); display: grid; gap: 6px; font: 400 12px/1.4 var(--mono); color: #c9c8e0; min-height: 126px; align-content: start; }
.hd-laneway .log li { display: flex; gap: 10px; align-items: baseline; white-space: nowrap; overflow: hidden; }
.hd-laneway .log b { color: var(--go); font-weight: 600; width: 12px; flex: none; }
.hd-laneway .log em { margin-left: auto; font-style: normal; color: #7f7e9e; }
.hd-laneway .log .ok { color: #fff; }
.hd-laneway .log .ok b { animation: hd-laneway-pulse 1.6s ease-in-out infinite; }
.hd-laneway .log .lb { color: var(--amber); }
.hd-laneway .log li.is-run b { color: var(--amber); }
@keyframes hd-laneway-pulse { 50% { opacity: 0.35; } }
.hd-laneway .dbv { display: grid; grid-template-columns: 210px minmax(0, 1fr); gap: 14px; align-items: start; }
.hd-laneway .db-foot { grid-column: 1 / -1; display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 10px 12px; border-radius: 9px; background: rgba(255,255,255,0.04); font: 400 12px var(--mono); color: #8b8aa8; }
.hd-laneway .db-foot code { color: var(--amber); }
.hd-laneway .tn { position: relative; display: flex; align-items: center; gap: 8px; height: 38px; padding: 0 10px; margin-bottom: 6px; border-radius: 8px; background: rgba(255,255,255,0.04); }
.hd-laneway .tn:not(.main) { margin-left: 20px; }
.hd-laneway .tn:not(.main)::before { content: ''; position: absolute; left: -13px; top: -25px; width: 10px; height: 44px; border-left: 1.5px solid #3f3f63; border-bottom: 1.5px solid #3f3f63; border-bottom-left-radius: 6px; }
.hd-laneway .tn.main .dot { background: var(--amber); box-shadow: 0 0 0 3px rgba(255,181,71,0.16); }
.hd-laneway .tn code { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hd-laneway .tn em { margin-left: auto; font: 400 12px var(--mono); font-style: normal; color: #8b8aa8; white-space: nowrap; }
.hd-laneway .tbl { border-radius: 10px; overflow: hidden; background: rgba(255,255,255,0.03); box-shadow: inset 0 0 0 1px rgba(255,255,255,0.06); }
.hd-laneway .tbl-cap { display: flex; justify-content: space-between; gap: 10px; padding: 11px 12px; border-bottom: 1px solid rgba(255,255,255,0.06); font-size: 12px; color: #8b8aa8; }
.hd-laneway .tbl-cap code { color: #fff; }
.hd-laneway .tr { display: grid; grid-template-columns: 44px minmax(0, 1fr) 52px 50px; gap: 8px; align-items: center; padding: 10px 12px; border-bottom: 1px solid rgba(255,255,255,0.05); font: 400 12px var(--mono); color: #d8d7ee; }
.hd-laneway .tr:last-child { border-bottom: 0; }
.hd-laneway .tr span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hd-laneway .tr.th { padding: 8px 12px; font-size: 12px; letter-spacing: 0.06em; text-transform: uppercase; color: #6f6e8e; }
.hd-laneway .tag { padding: 2px 6px; border-radius: 5px; font-style: normal; font-size: 12px; background: rgba(255,181,71,0.15); color: var(--amber); }
.hd-laneway .tag.free { background: rgba(255,255,255,0.07); color: #aeadc8; }
.hd-laneway .tag.team { background: rgba(61,220,151,0.14); color: var(--go); }
.hd-laneway .q { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: 9px; background: rgba(255,255,255,0.05); box-shadow: inset 0 0 0 1px rgba(255,255,255,0.06); }
.hd-laneway .q svg { width: 12px; height: 12px; flex: none; fill: none; stroke: #8b8aa8; stroke-width: 1.4; }
.hd-laneway .q code { color: #fff; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hd-laneway .hist { display: flex; align-items: flex-end; gap: 3px; height: 70px; margin: 14px 0 6px; padding-bottom: 6px; border-bottom: 1px solid rgba(255,255,255,0.06); }
.hd-laneway .hist i { flex: 1; border-radius: 2px 2px 0 0; background: rgba(142, 124, 192, 0.42); }
.hd-laneway .hist i.w { background: var(--amber); }
.hd-laneway .hist i.e { background: #ff7a7a; }
.hd-laneway .ll { display: grid; grid-template-columns: 88px 42px 112px minmax(0, 1fr); gap: 10px; align-items: center; padding: 10px 2px; border-bottom: 1px solid rgba(255,255,255,0.05); font-size: 12px; }
.hd-laneway .ll:last-child { border-bottom: 0; }
.hd-laneway .ll time { font: 400 12px var(--mono); color: #6f6e8e; }
.hd-laneway .ll code { font-size: 12px; color: #d8d7ee; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hd-laneway .ll > span:last-child { color: #c9c8e0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hd-laneway .lv { font: 600 12px/1 var(--mono); padding: 4px 0; border-radius: 5px; text-align: center; }
.hd-laneway .lv.w { background: rgba(255,181,71,0.16); color: var(--amber); }
.hd-laneway .lv.e { background: rgba(243,107,107,0.16); color: #ff8f8f; }
.hd-laneway .lv.i { background: rgba(61,220,151,0.14); color: var(--go); }
.hd-laneway .kpis { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-bottom: 10px; }
.hd-laneway .kpis div { padding: 11px 12px; border-radius: 9px; background: rgba(255,255,255,0.04); }
.hd-laneway .kpis em { display: block; font: 500 12px/1 var(--mono); font-style: normal; letter-spacing: 0.06em; text-transform: uppercase; color: #8b8aa8; }
.hd-laneway .kpis b { display: block; margin-top: 7px; font: 600 19px/1 var(--display); letter-spacing: -0.02em; color: #fff; }
.hd-laneway .er { display: grid; grid-template-columns: 150px minmax(0, 1fr) 54px 54px; align-items: center; gap: 12px; height: 42px; border-bottom: 1px solid rgba(255,255,255,0.05); font-size: 12.5px; }
.hd-laneway .er:last-child { border-bottom: 0; }
.hd-laneway .er.th { height: 30px; font: 500 12px var(--mono); letter-spacing: 0.06em; text-transform: uppercase; color: #6f6e8e; }
.hd-laneway .er span code { margin-right: 8px; font-size: 12px; color: var(--amber); }
.hd-laneway .er b { position: relative; height: 6px; border-radius: 3px; overflow: hidden; background: rgba(255,255,255,0.06); }
.hd-laneway .er b::after { content: ''; position: absolute; inset: 0; width: var(--w); border-radius: 3px; background: linear-gradient(90deg, var(--go), #a7f0cf); }
.hd-laneway .er em { font: 400 12px var(--mono); font-style: normal; text-align: right; color: #c9c8e0; }
.hd-laneway .job { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 11px 12px; margin-bottom: 8px; border-radius: 9px; background: rgba(255,255,255,0.04); }
.hd-laneway .job code { font-size: 12.5px; color: #fff; }
.hd-laneway .job em { display: block; margin-top: 4px; font: 400 12px var(--mono); font-style: normal; color: #8b8aa8; }
.hd-laneway .runs { display: flex; gap: 3px; flex: none; }
.hd-laneway .runs i { width: 7px; height: 18px; border-radius: 2px; background: var(--go); opacity: 0.85; }
.hd-laneway .runs i.bad { background: #ff7a7a; opacity: 1; }
.hd-laneway .code { margin-top: 12px; padding: 14px; border-radius: 10px; background: rgba(0,0,0,0.25); font-size: 12.5px; line-height: 1.6; color: #d8d7ee; white-space: pre-wrap; }
.hd-laneway .code .c { color: #7f7e9e; }
.hd-laneway .code .s { color: #ffcf8a; }
.hd-laneway .code .n { color: #f3a0b5; }
.hd-laneway .win-body.demo-rb { position: relative; padding-left: 34px; }
.hd-laneway .demo-rb::before { content: ''; position: absolute; left: 27px; top: 40px; bottom: 40px; width: 2px; background: rgba(255,255,255,0.08); }
.hd-laneway .rb { position: relative; display: grid; grid-template-columns: 60px minmax(0, 1fr) auto; align-items: center; gap: 12px; padding: 14px 12px; border-radius: 10px; }
.hd-laneway .rb + .rb { margin-top: 6px; }
.hd-laneway .rb .node { position: absolute; left: -12px; top: 50%; width: 10px; height: 10px; margin-top: -5px; border-radius: 50%; background: #14152c; box-shadow: 0 0 0 2px #4d4c6b; }
.hd-laneway .rb.now { background: rgba(61,220,151,0.08); }
.hd-laneway .rb.now .node { background: var(--go); box-shadow: 0 0 0 4px rgba(61,220,151,0.18); }
.hd-laneway .rb code { font-size: 12px; color: #9d9cbc; }
.hd-laneway .rb-msg { font-weight: 600; font-size: 13.5px; min-width: 0; }
.hd-laneway .rb-msg small { display: block; margin-top: 3px; font-weight: 400; font-size: 12px; color: #8b8aa8; }
.hd-laneway .rb em { font: 600 12px/1 var(--mono); font-style: normal; color: var(--go); padding: 6px 9px; border-radius: 99px; background: rgba(61,220,151,0.14); }
.hd-laneway .rb button { height: 30px; padding: 0 11px; border-radius: 8px; background: rgba(255,255,255,0.08); font-size: 12.5px; font-weight: 600; transition: background 0.3s, color 0.3s; }
.hd-laneway .rb button:hover { background: var(--amber); color: var(--ink); }
@media (max-height: 840px) and (min-width: 761px) {
.hd-laneway .hero { padding-top: 118px; }
.hd-laneway .cmd { margin-top: 26px; }
.hd-laneway .tour { margin-top: 48px; }
}
@media (max-width: 1080px) {
.hd-laneway .rail a { padding: 0 10px; }
}
@media (max-width: 1080px) {
.hd-laneway .rail { display: none; }
.hd-laneway .nav { width: calc(100% - 24px); grid-template-columns: minmax(0, 1fr) auto; }
.hd-laneway .signin, .hd-laneway .cta { display: none; }
.hd-laneway .burger { display: block; }
.hd-laneway .mobile-menu,
.hd-laneway .mobile-menu--noscript {
  position: absolute; top: calc(100% + 10px); right: 0; z-index: 55;
  width: min(320px, calc(100vw - 48px)); padding: 8px;
  display: grid; gap: 4px;
  border: 1px solid rgba(255,255,255,0.14); border-radius: 14px;
  background: rgba(22,23,48,0.98);
  box-shadow: 0 18px 44px rgba(0,0,0,0.4);
  backdrop-filter: blur(18px); -webkit-backdrop-filter: blur(18px);
}
.hd-laneway .mobile-menu[hidden] { display: none; }
.hd-laneway .mobile-menu--noscript { display: grid; }
.hd-laneway .mobile-menu a {
  display: flex; align-items: center; min-height: 44px; padding: 0 14px;
  border-radius: 9px; color: rgba(255,255,255,0.88); font-size: 14.5px;
}
.hd-laneway .mobile-menu a:hover { color: #fff; background: rgba(255,255,255,0.1); }
.hd-laneway .mobile-menu a:focus-visible { color: #fff; background: rgba(255,255,255,0.1); outline: 3px solid var(--amber); outline-offset: 2px; }
.hd-laneway .mobile-menu .mobile-menu-actions { display: grid; gap: 6px; margin-top: 6px; padding-top: 10px; border-top: 1px solid rgba(255,255,255,0.16); }
.hd-laneway .mobile-menu .mobile-login,
.hd-laneway .mobile-menu .mobile-join { justify-content: center; font-weight: 700; }
.hd-laneway .mobile-menu .mobile-login { border: 1px solid rgba(255,255,255,0.18); }
.hd-laneway .mobile-menu .mobile-join { background: linear-gradient(180deg, #ffc566, #ffaa38); color: #181a35; }
.hd-laneway .mobile-menu .mobile-join:hover { background: linear-gradient(180deg, #ffcd78, #ffb347); color: #181a35; }
.hd-laneway .panel { grid-template-columns: minmax(0, 1fr); gap: 28px; padding: 32px; }
.hd-laneway .p-btn { margin-top: 22px; }
.hd-laneway .tabs { display: flex; overflow-x: auto; scrollbar-width: none; }
.hd-laneway .tab { flex: 0 0 auto; padding: 0 16px; }
}
@media (max-width: 760px) {
.hd-laneway .nav { width: calc(100% - 24px); margin: 0; top: 10px; height: 56px; padding: 0 7px 0 14px; }
.hd-laneway .signin, .hd-laneway .cta { display: none; }
.hd-laneway .burger { display: block; }
.hd-laneway .hero { padding: 96px 16px 0; }
.hd-laneway .title { font-size: 44px; line-height: 1.02; }
.hd-laneway .sub { font-size: 16px; }
.hd-laneway .cmd { margin-top: 26px; }
.hd-laneway .cmd textarea, .hd-laneway .ph { font-size: 14px; }
.hd-laneway .hint { display: none; }
.hd-laneway .repo { margin-right: auto; }
.hd-laneway .tour { padding: 0 12px; margin-top: 24px; }
.hd-laneway .panel { padding: 24px 20px; }
.hd-laneway .p-copy h2 { font-size: 27px; }
.hd-laneway .win-body { padding: 12px; min-height: 0; }
.hd-laneway .pv-grid { grid-template-columns: minmax(0, 1fr); }
.hd-laneway .checks { grid-template-columns: 1fr 1fr; }
.hd-laneway .dbv { grid-template-columns: minmax(0, 1fr); }
.hd-laneway .ll { grid-template-columns: 42px minmax(0, 1fr); }
.hd-laneway .ll time { display: none; }
.hd-laneway .ll > span:last-child { grid-column: 1 / -1; }
.hd-laneway .er { grid-template-columns: 112px minmax(0, 1fr) 50px; }
.hd-laneway .er > :nth-child(4) { display: none; }
.hd-laneway .tr { grid-template-columns: 40px minmax(0, 1fr) 46px; }
.hd-laneway .tr > :nth-child(4) { display: none; }
.hd-laneway .runs i { width: 5px; }
}
@media (max-width: 420px) {
.hd-laneway .logo-word { font-size: 20px; }
}
.hd-laneway .feature-preview { padding:24px; display:grid; align-content:center; gap:12px; }
.hd-laneway .feature-preview h3 { font-size:22px; line-height:1.3; font-weight:700; color:#fff; }
.hd-laneway .feature-preview p { color:#d2cedf; font-size:13px; line-height:1.6; }
.hd-laneway .feature-preview .preview-caption { font-size:12px; color:#f2cf91; font-weight:700; }
.hd-laneway .feature-preview ul { list-style:none; display:grid; gap:8px; }
.hd-laneway .feature-preview li { background:rgba(255,255,255,.06); border:1px solid rgba(255,255,255,.14); border-radius:10px; padding:12px; display:grid; gap:4px; }
.hd-laneway .feature-preview li b { color:#fff; font-size:14px; }
.hd-laneway .feature-preview li span { color:#d2cedf; font-size:13px; }
.hd-laneway .hero-actions { display:flex; flex-wrap:wrap; justify-content:center; gap:12px; max-width:620px; margin:28px auto 0; }
.hd-laneway .hero-actions .sbtn { min-height:48px; height:auto; padding:12px 18px; text-align:center; white-space:normal; clip-path:none; border-radius:12px; }
.hd-laneway .booking-help { margin: 18px auto 0; width: fit-content; max-width: 100%; padding: 10px 16px; border-radius: 14px; background: rgba(20,18,42,.88); color: #fff; font-size: 15px; line-height: 1.55; text-wrap: balance; }
.hd-laneway .booking-help a { color: #ffce87; font-weight: 700; text-decoration: underline; text-underline-offset: 3px; }
.hd-laneway .booking-help a:focus-visible { outline: 2px solid #fff; outline-offset: 3px; }
.hd-laneway .hero-actions .sbtn:hover { padding:12px 18px; }
.hd-laneway .sbtn:focus-visible { clip-path:none; border-radius:10px; }
.hd-laneway :is(a,button):focus-visible { outline:3px solid #ffcf84; outline-offset:3px; }
.hd-laneway .title .t-soft { color:#fff; }
.hd-laneway .tabs { background:#28233f; }
.hd-laneway .tabs .tab { min-height:44px; color:#f3f0f6; }
.hd-laneway .tabs .tab.is-on { color:var(--ink); }
.hd-laneway .p-kicker { color:#a04b14; }
@media (max-width: 768px) {
  .hd-laneway .hero-actions { flex-direction:column; align-items:stretch; margin-top:18px; }
  .hd-laneway .hero-actions .sbtn { justify-content:center; }
  .hd-laneway .tabs { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)) !important; overflow:visible; }
  .hd-laneway .tab { white-space:normal; height:auto; min-height:48px; padding:8px; line-height:1.3; }
}
@media (prefers-reduced-motion: reduce), (max-width: 768px) {
  .hd-laneway .rail-chip, .hd-laneway .logo:hover .ld { animation:none; }
}

`

/* static markup — the effect below brings it to life */
const markup = (authenticated: boolean) => String.raw`
<div class="laneway" id="laneway">
<section class="stage" id="stage">
  <div class="sky-wrap" aria-hidden="true">
    <picture>
      <source media="(max-width: 480px)" srcset="/templates/aura-unisex/about-interior-480.webp">
      <source media="(max-width: 800px)" srcset="/templates/aura-unisex/about-interior-760.webp">
      <img aria-hidden="true" class="salon-photo" src="/templates/aura-unisex/about-interior-1080.webp" width="1080" height="810" alt="" fetchpriority="high">
    </picture>
  </div>
  <div class="nav-layer">
    <header class="nav" id="nav" role="banner">
      <div class="nav-l">
        <a class="logo" href="#laneway" id="logo" aria-label="Nexora SalonOS, back to top">
          <svg class="logo-mark" viewBox="0 0 32 32" fill="none" aria-hidden="true">
            <rect class="lt" width="32" height="32" rx="9" />
            <path class="lr" d="M12.5 27V6.5M12.5 20.5c0-5 7.5-5 7.5-9.5V6.5" />
            <path class="ld" d="M12.5 27V6.5M12.5 20.5c0-5 7.5-5 7.5-9.5V6.5" />
          </svg>
          <span class="logo-word">NEXORA <b>SalonOS</b></span>
        </a>
      </div>
      <nav class="rail" id="rail" aria-label="Primary navigation">
        <span class="rail-chip" id="railChip"></span>
        <a href="/salon-os#platform">Platform</a>
        <a href="/salon-onboarding#templates">Templates</a>
        <a href="/salon-os#ai-tools">AI Tools</a>
        <a href="/pricing">Pricing</a>
        <a href="/customer-app">Customer App</a>
        <a href="/growth-partner-rewards">Partner Rewards</a>
      </nav>
      <div class="actions"><span data-site-search style="display:flex"></span>
        <a class="header-whatsapp" href="https://wa.me/917852877721?text=Hi%2C%20I%20found%20your%20website%20and%20I%27d%20like%20more%20information%20about%20NEXORA%20Salon%20OS." target="_blank" rel="noopener noreferrer" data-nexora-whatsapp-cta="desktop-header" aria-label="Chat with NEXORA on WhatsApp" title="WhatsApp Support">WhatsApp</a>
        ${authenticated ? '' : '<a class="signin" href="/login">Login</a>'}
        <a class="sbtn sbtn-amber cta" href="/login${authenticated ? '' : '?auth=signup'}"><span>${authenticated ? 'Open Workspace' : 'Join Nexora'}</span><i class="chev" aria-hidden="true"></i></a>
        <button type="button" id="burger" class="burger" aria-label="Open navigation menu" aria-controls="mobileMenu" aria-expanded="false"><span></span><span></span><span></span></button>
      </div>
      <nav class="mobile-menu" id="mobileMenu" aria-label="Mobile navigation" hidden>
        <a href="/salon-os#platform">Platform</a>
        <a href="/salon-onboarding#templates">Templates</a>
        <a href="/salon-os#ai-tools">AI Tools</a>
        <a href="/pricing">Pricing</a>
        <a href="/customer-app">Customer App</a>
        <a href="/growth-partner-rewards">Partner Rewards</a>
        <div class="mobile-menu-actions">
          ${authenticated ? '' : '<a class="mobile-login" href="/login">Login</a>'}
          <a class="mobile-join" href="/login${authenticated ? '' : '?auth=signup'}">${authenticated ? 'Open Workspace' : 'Join Nexora'} <span aria-hidden="true">»</span></a>
        </div>
      </nav>
      <noscript>
        <nav class="mobile-menu mobile-menu--noscript" aria-label="Mobile navigation">
          <a href="/salon-os#platform">Platform</a>
          <a href="/salon-onboarding#templates">Templates</a>
          <a href="/salon-os#ai-tools">AI Tools</a>
          <a href="/pricing">Pricing</a>
          <a href="/customer-app">Customer App</a>
          <a href="/growth-partner-rewards">Partner Rewards</a>
          <div class="mobile-menu-actions">
            ${authenticated ? '' : '<a class="mobile-login" href="/login">Login</a>'}
            <a class="mobile-join" href="/login${authenticated ? '' : '?auth=signup'}">${authenticated ? 'Open Workspace' : 'Join Nexora'} <span aria-hidden="true">»</span></a>
          </div>
        </nav>
      </noscript>
    </header>
  </div>
  <div class="hero" id="hero">
    <h2 class="title" id="title" tabindex="-1">
      <span class="t-soft">All-in-one salon</span>
      <span class="t-strong">management for India.</span>
    </h2>
    <p class="sub" data-in>With NEXORA SalonOS, manage bookings, customers, staff and billing. Customers can book on your salon website. Features vary by plan.</p>
    <div class="hero-actions" aria-label="Get started with NEXORA">
      <a class="sbtn sbtn-amber" href="/login${authenticated ? '' : '?auth=signup&amp;pricing_entry=free'}"><span>${authenticated ? 'Open Workspace' : 'Start Free Forever'}</span><i class="chev" aria-hidden="true"></i></a>
      <a class="sbtn sbtn-ink" href="/salon-onboarding#templates"><span>Explore 16 Website Templates</span><i class="chev" aria-hidden="true"></i></a>
    </div>
    <p class="booking-help">Get <a href="/salon-os#ai-voice-booking">AI Voice Booking</a> guidance, then book online.<br>
      <a href="/faq#otp-voice">WhatsApp OTP</a> verification happens on screen. Never say your code aloud.</p>
  </div>
  <section class="tour" id="tour" data-in>
    <div class="tabs" id="tabs" role="tablist" aria-label="SalonOS platform features" style="grid-template-columns: repeat(4, minmax(0, 1fr))">
      <button type="button" class="tab is-on" id="laneway-tab-0" data-tab="0" role="tab" aria-selected="true" aria-controls="laneway-panel-0" tabindex="0"><b class="tab-bar"></b>Salon Website Builder</button>
      <button type="button" class="tab" id="laneway-tab-1" data-tab="1" role="tab" aria-selected="false" aria-controls="laneway-panel-1" tabindex="-1"><b class="tab-bar"></b>Appointments &amp; Queue</button>
      <button type="button" class="tab" id="laneway-tab-2" data-tab="2" role="tab" aria-selected="false" aria-controls="laneway-panel-2" tabindex="-1"><b class="tab-bar"></b>Billing &amp; Deposits</button>
      <button type="button" class="tab" id="laneway-tab-3" data-tab="3" role="tab" aria-selected="false" aria-controls="laneway-panel-3" tabindex="-1"><b class="tab-bar"></b>Automations</button>
    </div>
    <div class="panels">
      <article class="panel is-on" id="laneway-panel-0" data-panel="0" role="tabpanel" aria-labelledby="laneway-tab-0" aria-hidden="false" tabindex="0">
        <div class="p-copy">
          <span class="p-kicker">01 / Salon Website Builder</span>
          <h2>Build your own salon website</h2>
          <ul>
            <li>Add your salon information, services and prices</li>
            <li>Share a clear website and booking link with customers</li>
            <li>Keep service and appointment information easy to explore</li>
          </ul>
          <a class="sbtn sbtn-ink p-btn" href="/salon-onboarding#templates"><span>Open the templates page</span><i class="chev"></i></a>
        </div>
        <div class="win">
          <div class="win-bar"><span class="crumb">NEXORA <s>/</s> SalonOS <s>/</s> <b>website workspace</b></span><span class="env"><span class="dot"></span>CORE PRODUCT</span></div>
          <div class="win-body" style="min-height:300px;padding:24px;display:grid;align-content:center;gap:16px;background-color:#14152c">
            <div>
              <span style="display:inline-block;font-size:10px;font-weight:800;letter-spacing:.16em;color:#caa66e">SALON WEBSITE WORKSPACE</span>
              <h3 style="margin-top:8px;font-size:22px;line-height:1.25;font-weight:800;color:#f7f4ff">Your salon information, ready to share.</h3>
              <p style="margin-top:8px;max-width:440px;font-size:13px;line-height:1.7;color:#c8c4d8">Add your services, location, contact details and booking options from your salon workspace.</p>
            </div>
            <div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">
              <div style="padding:14px;border:1px solid rgba(255,255,255,.12);border-radius:12px;background:rgba(255,255,255,.04)"><b style="font-size:12px;color:#fff">Business profile</b><p style="margin-top:5px;font-size:11px;color:#bcb7cf">Brand, location and contact</p></div>
              <div style="padding:14px;border:1px solid rgba(255,255,255,.12);border-radius:12px;background:rgba(255,255,255,.04)"><b style="font-size:12px;color:#fff">Service catalogue</b><p style="margin-top:5px;font-size:11px;color:#bcb7cf">Services, duration and pricing</p></div>
              <div style="padding:14px;border:1px solid rgba(255,255,255,.12);border-radius:12px;background:rgba(255,255,255,.04)"><b style="font-size:12px;color:#fff">Online booking</b><p style="margin-top:5px;font-size:11px;color:#bcb7cf">Customer booking journey</p></div>
              <div style="padding:14px;border:1px solid rgba(255,255,255,.12);border-radius:12px;background:rgba(255,255,255,.04)"><b style="font-size:12px;color:#fff">Salon operations</b><p style="margin-top:5px;font-size:11px;color:#bcb7cf">Plan-dependent owner tools</p></div>
            </div>
            <p style="font-size:11px;color:#a9a3bd">Explore all 16 designs on the website templates page.</p>
          </div>
        </div>
      </article>
      <article class="panel" id="laneway-panel-1" data-panel="1" role="tabpanel" aria-labelledby="laneway-tab-1" aria-hidden="true" tabindex="0" hidden>
        <div class="p-copy">
          <span class="p-kicker">02 / Appointments &amp; Queue</span>
          <h2>Appointments and walk-in queues</h2>
          <ul>
            <li>Manage bookings and walk-ins together</li>
            <li>Manage staff access according to your plan</li>
            <li>Manage bookings and availability by location where supported</li>
          </ul>
          <a class="sbtn sbtn-ink p-btn" href="/salon-os#platform"><span>Explore appointments</span><i class="chev"></i></a>
        </div>
        <div class="win">
          <div class="win-bar"><span class="crumb">Nexora <s>/</s> SalonOS <s>/</s> <b>appointments</b></span><span class="env"><span class="dot"></span>demo queue</span></div>
          <div class="win-body dbv">
            <div class="tree">
              <div class="tn main"><span class="dot"></span><code>nexora-salonos</code><em>Jaipur demo</em></div>
              <div class="tn"><span class="dot"></span><code>jaipur-flagship</code><em>walk-ins</em></div>
              <div class="tn"><span class="dot"></span><code>c-scheme-studio</code><em>bookings</em></div>
              <div class="tn"><span class="dot"></span><code>vaishali-lounge</code><em>available</em></div>
            </div>
            <div class="tbl">
              <div class="tbl-cap"><code>appointments</code><span>jaipur-flagship · demo</span></div>
              <div class="tr th"><span>id</span><span>service</span><span>queue</span><span>date</span></div>
              <div class="tr"><span>1042</span><span>Haircut</span><span><i class="tag">Booked</i></span><span>Mar 02</span></div>
              <div class="tr"><span>1043</span><span>Hair spa</span><span><i class="tag free">Walk-in</i></span><span>Mar 02</span></div>
              <div class="tr"><span>1044</span><span>Styling</span><span><i class="tag">Booked</i></span><span>Mar 03</span></div>
              <div class="tr"><span>1045</span><span>Nails</span><span><i class="tag team">Next</i></span><span>Mar 04</span></div>
              <div class="tr"><span>1046</span><span>Facial</span><span><i class="tag free">Walk-in</i></span><span>Mar 05</span></div>
              <div class="tr"><span>1047</span><span>Beard trim</span><span><i class="tag">Booked</i></span><span>Mar 05</span></div>
            </div>
            <div class="db-foot"><span><code>Nexora SalonOS</code> · sample queue</span><span>demo only · no customer data</span></div>
          </div>
        </div>
      </article>
      <article class="panel" id="laneway-panel-2" data-panel="2" role="tabpanel" aria-labelledby="laneway-tab-2" aria-hidden="true" tabindex="0" hidden>
        <div class="p-copy">
          <span class="p-kicker">03 / Billing &amp; Deposits</span>
          <h2>Razorpay deposits and INR billing</h2>
          <ul>
            <li>Collect online booking deposits when payment setup is enabled</li>
            <li>Review INR payments and billing records</li>
            <li>Check available payment and billing tools for your plan</li>
          </ul>
          <a class="sbtn sbtn-ink p-btn" href="/salon-os#platform"><span>Explore billing &amp; POS</span><i class="chev"></i></a>
        </div>
        <div class="win">
          <div class="win-bar"><span class="crumb">Nexora <s>/</s> SalonOS <s>/</s> <b>billing demo</b></span><span class="env"><span class="dot"></span>sample ledger</span></div>
          <div class="win-body feature-preview">
            <p class="preview-caption">ILLUSTRATIVE OVERVIEW · NO LIVE PAYMENTS</p>
            <h3>Manage payments and billing</h3>
            <ul><li><b>Booking deposits</b><span>Review supported online payments</span></li><li><b>Billing and invoices</b><span>Record salon transactions</span></li><li><b>Payment status</b><span>Check payment confirmation and receipts</span></li></ul>
            <p>Availability depends on plan and payment provider setup.</p>
          </div>
        </div>
      </article>
      <article class="panel" id="laneway-panel-3" data-panel="3" role="tabpanel" aria-labelledby="laneway-tab-3" aria-hidden="true" tabindex="0" hidden>
        <div class="p-copy">
          <span class="p-kicker">04 / Automations</span>
          <h2>WhatsApp and email booking alerts</h2>
          <ul>
            <li>Send appointment confirmations where enabled</li>
            <li>Use plan-based WhatsApp and email reminders</li>
            <li>WhatsApp requires the appropriate provider setup and consent</li>
          </ul>
          <a class="sbtn sbtn-ink p-btn" href="/salon-os#platform"><span>Explore automations</span><i class="chev"></i></a>
        </div>
        <div class="win">
          <div class="win-bar"><span class="crumb">Nexora <s>/</s> SalonOS <s>/</s> <b>automations</b></span><span class="env"><span class="dot"></span>nexora-salonos.demo</span></div>
          <div class="win-body feature-preview">
            <p class="preview-caption">ILLUSTRATIVE OVERVIEW · NO MESSAGES SENT</p>
            <h3>Keep customers informed</h3>
            <ul><li><b>Appointment confirmation</b><span>Let customers know their booking is confirmed</span></li><li><b>Booking reminder</b><span>Share a reminder where your plan supports it</span></li><li><b>WhatsApp updates</b><span>Requires the appropriate integration and consent</span></li></ul>
            <p>Actual delivery depends on your configured workflow.</p>
          </div>
        </div>
      </article>
    </div>
  </section>
</section>
</div>
`

export default function DeployPlatformHeaderLaneway({ authenticated = false }: { authenticated?: boolean }) {
  const [host,setHost]=useState<HTMLElement|null>(null)
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    FONTS.forEach((href) => {
      if (document.querySelector(`link[href="${href}"]`)) return
      const l = document.createElement('link')
      l.rel = 'stylesheet'; l.href = href
      document.head.appendChild(l)
    })
    if (!ref.current) return
    setHost(ref.current.querySelector<HTMLElement>("[data-site-search]"))
    return runHero(ref.current)
  }, [authenticated])
  return (
    <>
      <style>{CSS}</style>
      {host && createPortal(<PublicSearch/>,host)}
      <div ref={ref} className="hd-laneway" dangerouslySetInnerHTML={{ __html: markup(authenticated) }} />
    </>
  )
}

function runHero(rootEl: HTMLDivElement) {
  const cleanups: Array<() => void> = [];
  const $ = <T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = rootEl): T => {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`Missing Laneway element: ${selector}`);
    return element;
  };
  const $$ = (selector: string, root: ParentNode = rootEl): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(selector)];
  const freeAction = $<HTMLAnchorElement>('.hero-actions .sbtn-amber');
  const templatesAction = $<HTMLAnchorElement>('.hero-actions .sbtn-ink');
  const onFreeAction = () => new URL(freeAction.href).searchParams.has('pricing_entry') && trackNexoraMarketingEvent('free_forever_click', { placement: 'homepage_laneway' });
  const onTemplatesAction = () => trackNexoraMarketingEvent('homepage_cta_click', {
    cta_id: 'explore_16_templates', placement: 'homepage_laneway', destination: '/salon-onboarding#templates',
  });
  freeAction.addEventListener('click', onFreeAction);
  templatesAction.addEventListener('click', onTemplatesAction);
  cleanups.push(() => {
    freeAction.removeEventListener('click', onFreeAction);
    templatesAction.removeEventListener('click', onTemplatesAction);
  });


  /* ---------- accessible mobile navigation ---------- */
  const nav = $('#nav');
  const burger = $<HTMLButtonElement>('.burger');
  const mobileMenu = $('#mobileMenu');
  // Use the live viewport width for the same inclusive breakpoint as the CSS.
  // This avoids a stale MediaQueryList snapshot when the page is resized/reloaded
  // between responsive browser checks.
  const isMobileNavigationViewport = () => window.innerWidth <= 900;
  function setMenuOpen(open: boolean, focusFirst = false) {
    const nextOpen = Boolean(open && isMobileNavigationViewport());
    mobileMenu.hidden = !nextOpen;
    burger.setAttribute('aria-expanded', String(nextOpen));
    burger.setAttribute('aria-label', nextOpen ? 'Close navigation menu' : 'Open navigation menu');
    if (nextOpen && focusFirst) mobileMenu.querySelector<HTMLAnchorElement>('a[href]')?.focus();
  }
  const onBurgerClick = (event: MouseEvent) => setMenuOpen(burger.getAttribute('aria-expanded') !== 'true', event.detail === 0);
  let pendingMenuHash: string | null = null;
  let menuFocusFrame = 0;
  const restoreMenuFocus = () => {
    if (menuFocusFrame) cancelAnimationFrame(menuFocusFrame);
    menuFocusFrame = requestAnimationFrame(() => {
      menuFocusFrame = 0;
      if (burger.isConnected && mobileMenu.hidden && isMobileNavigationViewport()) {
        burger.focus({ preventScroll: true });
      }
    });
  };
  const onMenuHashChange = () => {
    if (pendingMenuHash && window.location.hash === pendingMenuHash) {
      pendingMenuHash = null;
      restoreMenuFocus();
    }
  };
  const onMobileMenuClick = (event: MouseEvent) => {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest('a[href]');
    if (!(link instanceof HTMLAnchorElement)) return;
    const destination = new URL(link.href, window.location.href);
    const samePageHash = destination.origin === window.location.origin
      && destination.pathname === window.location.pathname
      && destination.search === window.location.search && Boolean(destination.hash);
    pendingMenuHash = samePageHash ? destination.hash : null;
    setMenuOpen(false);
    burger.focus({ preventScroll: true });
    if (samePageHash && destination.hash === window.location.hash) {
      pendingMenuHash = null;
      restoreMenuFocus();
    }
  };
  const onOutsideMenuPointerDown = (event: PointerEvent) => {
    if (event.target instanceof Node && !nav.contains(event.target)) setMenuOpen(false);
  };
  const onMobileMenuKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || mobileMenu.hidden) return;
    event.preventDefault();
    setMenuOpen(false);
    burger.focus({ preventScroll: true });
  };
  const onNavViewportChange = () => {
    if (!isMobileNavigationViewport()) setMenuOpen(false);
  };
  burger.addEventListener('click', onBurgerClick);
  mobileMenu.addEventListener('click', onMobileMenuClick);
  document.addEventListener('pointerdown', onOutsideMenuPointerDown, true);
  document.addEventListener('keydown', onMobileMenuKeyDown, true);
  window.addEventListener('resize', onNavViewportChange);
  window.addEventListener('hashchange', onMenuHashChange);
  cleanups.push(() => {
    burger.removeEventListener('click', onBurgerClick);
    mobileMenu.removeEventListener('click', onMobileMenuClick);
    document.removeEventListener('pointerdown', onOutsideMenuPointerDown, true);
    document.removeEventListener('keydown', onMobileMenuKeyDown, true);
    window.removeEventListener('resize', onNavViewportChange);
    window.removeEventListener('hashchange', onMenuHashChange);
    if (menuFocusFrame) cancelAnimationFrame(menuFocusFrame);
  });

  /* ---------- tabs ---------- */
  const tabs = $$('.tab');
  const panels = tabs.map((tab) => { const id = tab.getAttribute('aria-controls'); return id ? rootEl.querySelector<HTMLElement>(`#${window.CSS.escape(id)}`) : null; });
  function selectTab(i: number) {
    const tabI = Math.min(Math.max(Number(i) || 0, 0), tabs.length - 1);
    tabs.forEach((t, k) => {
      const active = k === tabI;
      t.classList.toggle('is-on', active);
      t.setAttribute('aria-selected', String(active));
      t.tabIndex = active ? 0 : -1;
    });
    panels.forEach((p, k) => {
      if (!p) return;
      const active = k === tabI;
      p.classList.toggle('is-on', active);
      p.hidden = !active;
      p.setAttribute('aria-hidden', String(!active));
    });
  }
  tabs.forEach((t, k) => {
    const onTabClick = () => selectTab(k);
    const onTabKeyDown = (event: KeyboardEvent) => {
      let next = -1;
      if (event.key === 'ArrowRight') next = (k + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') next = (k - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      if (next < 0) return;
      event.preventDefault();
      selectTab(next);
      tabs[next].focus();
    };
    t.addEventListener('click', onTabClick);
    t.addEventListener('keydown', onTabKeyDown);
    cleanups.push(() => {
      t.removeEventListener('click', onTabClick);
      t.removeEventListener('keydown', onTabKeyDown);
    });
  });

  burger.disabled = false;
  rootEl.setAttribute('data-laneway-controls-ready', '');
  cleanups.push(() => {
    burger.disabled = true;
    rootEl.removeAttribute('data-laneway-controls-ready');
  });

  const root = $('#laneway');
  const logo = $('#logo');
  const onLogoClick = (event: MouseEvent) => {
    event.preventDefault();
    const top = root.getBoundingClientRect().top;
    if (top < 0) window.scrollBy({ top, behavior: 'instant' });
  };
  const onScroll = () => nav.classList.toggle('is-solid', root.getBoundingClientRect().top < -60);
  logo.addEventListener('click', onLogoClick);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  cleanups.push(() => {
    logo.removeEventListener('click', onLogoClick);
    window.removeEventListener('scroll', onScroll);
  });

  const rail = $('#rail'), chip = $('#railChip');
  const railLinks = [...rail.querySelectorAll('a')];
  const updateRailCurrent = () => {
    for (const link of railLinks) {
      const target = new URL(link.href);
      if (target.pathname === location.pathname && target.hash && target.hash === location.hash) {
        link.setAttribute('aria-current', 'location');
      } else link.removeAttribute('aria-current');
    }
  };
  for (const link of railLinks) {
    const highlight = () => {
      railLinks.forEach(item => item.classList.toggle('is-hot', item === link));
      chip.style.left = link.offsetLeft + 'px';
      chip.style.width = link.offsetWidth + 'px';
      chip.style.opacity = '1';
    };
    link.addEventListener('mouseenter', highlight);
    cleanups.push(() => link.removeEventListener('mouseenter', highlight));
  }
  const clearHighlight = () => {
    chip.style.opacity = '0';
    railLinks.forEach(link => link.classList.remove('is-hot'));
  };
  rail.addEventListener('mouseleave', clearHighlight);
  window.addEventListener('hashchange', updateRailCurrent);
  window.addEventListener('popstate', updateRailCurrent);
  updateRailCurrent();
  return () => {
    rail.removeEventListener('mouseleave', clearHighlight);
    window.removeEventListener('hashchange', updateRailCurrent);
    window.removeEventListener('popstate', updateRailCurrent);
    cleanups.forEach(cleanup => cleanup());
  };
}
