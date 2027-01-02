/**
 * DeployPlatformHeaderLaneway — DeployPlatformHeaderLaneway
 * 100% self-contained: one file, React 18 + the imports below. Fonts load from
 * Google Fonts; images/media load from cdn.header.design.
 *
 *
 */
'use client'
import { gsap } from 'gsap'
import type * as Three from 'three'
import { useLayoutEffect, useRef, useState } from 'react'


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
  position: absolute; top: 0; left: 0; right: 0; height: 100vh; height: 100svh; overflow: hidden;
  
  background: linear-gradient(180deg, #2a3170 0%, #6a5ea8 34%, #ee9a9a 62%, #ffcf9e 76%, #3a3150 77%, #2a2640 100%);
}
.hd-laneway #city { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.hd-laneway .shade {
  position: absolute; inset: 0; pointer-events: none;
  background:
    linear-gradient(180deg, rgba(20, 22, 52, 0.42) 0%, rgba(20, 22, 52, 0) 30%),
    linear-gradient(0deg, var(--night) 0%, rgba(19, 20, 43, 0) 26%);
}
.hd-laneway .focus {
  position: absolute; inset: 0; pointer-events: none;
  backdrop-filter: blur(7px) saturate(0.8) brightness(0.84); -webkit-backdrop-filter: blur(7px) saturate(0.8) brightness(0.84);
  -webkit-mask-image: radial-gradient(ellipse 50% 32% at 50% 28%, #000 35%, transparent 80%);
  mask-image: radial-gradient(ellipse 50% 32% at 50% 28%, #000 35%, transparent 80%);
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
.hd-laneway .rail a {
  position: relative; z-index: 1; min-height: 44px; padding: 0 14px;
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  color: rgba(255,255,255,0.74); font-size: 14.5px; font-weight: 500;
  white-space: nowrap; transition: color 0.25s;
}
.hd-laneway .rail a.is-hot,
.hd-laneway .rail a[data-mega-trigger][aria-expanded="true"] { color: #fff; }
.hd-laneway .rail a[data-mega-trigger]:focus-visible { outline: 2px solid var(--amber); outline-offset: -4px; border-radius: 8px; }
.hd-laneway .rail .rail-caret {
  width: 7px; height: 7px; flex: none; margin-top: -3px;
  border-right: 1.5px solid currentColor; border-bottom: 1.5px solid currentColor;
  transform: rotate(45deg); transition: transform .2s var(--ease);
}
.hd-laneway .rail a[data-mega-trigger][aria-expanded="true"] .rail-caret { transform: translateY(3px) rotate(225deg); }
.hd-laneway .mega-menu[hidden] { display: none; }
.hd-laneway .mega-menu {
  --mega-origin-x: 50%;
  --mega-origin-y: 0px;
  position: fixed; z-index: 70; width: min(760px, calc(100vw - 32px));
  max-height: min(560px, calc(100vh - 24px)); overflow: auto; overscroll-behavior: contain;
  padding: 20px; border: 1px solid rgba(255,255,255,.18); border-radius: 20px;
  color: #20203b; background: linear-gradient(145deg, #fffdf9, #f5f0e8);
  box-shadow: 0 28px 72px rgba(5,7,26,.46), inset 0 1px 0 rgba(255,255,255,.9);
  opacity: 0; pointer-events: auto; transform: translateY(-5px) scale(.965);
  transform-origin: var(--mega-origin-x) var(--mega-origin-y);
  transition: opacity .18s ease, transform .24s cubic-bezier(.22,.78,.22,1.04);
}
.hd-laneway .mega-menu.is-visible { opacity: 1; transform: translateY(0) scale(1); }
.hd-laneway .mega-menu.is-closing { opacity: 0; pointer-events: none; transform: translateY(-5px) scale(.965); }
.hd-laneway .mega-menu__top { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 16px; }
.hd-laneway .mega-menu__eyebrow { display: block; color: #a65b1f; font: 600 10px/1.2 var(--mono); letter-spacing: .14em; text-transform: uppercase; }
.hd-laneway .mega-menu__title { margin-top: 5px; color: #191a36; font: 700 clamp(21px,2.3vw,27px)/1.08 var(--display); letter-spacing: -.035em; }
.hd-laneway .mega-menu__close {
  display: grid; place-items: center; flex: none; width: 38px; height: 38px;
  border: 1px solid #e0d8cc; border-radius: 11px; color: #4b4d6b; background: #fff;
  font-size: 21px; line-height: 1; cursor: pointer;
}
.hd-laneway .mega-menu__close:hover { color: #171832; background: #f2ece2; }
.hd-laneway .mega-menu__close:focus-visible,
.hd-laneway .mega-menu a:focus-visible { outline: 3px solid #9a6bd5; outline-offset: 3px; }
.hd-laneway .mega-menu__body { display: grid; grid-template-columns: minmax(0,1fr) minmax(190px,.62fr); gap: 14px; align-items: stretch; }
.hd-laneway .mega-menu__grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 10px; }
.hd-laneway .mega-menu__card {
  display: grid; grid-template-columns: 38px minmax(0,1fr); gap: 11px; align-items: start;
  min-width: 0; padding: 14px 13px; border: 1px solid #e7e0d6; border-radius: 13px;
  color: #252542; background: rgba(255,255,255,.78); transition: border-color .18s, transform .18s, background .18s;
}
.hd-laneway .mega-menu__card:hover { transform: translateY(-2px); border-color: #c8b7e4; background: #fff; }
.hd-laneway .mega-menu__icon {
  display: grid; place-items: center; width: 38px; height: 38px; border-radius: 11px;
  color: #6243a7; background: #eee8f8; font: 700 12px/1 var(--mono);
}
.hd-laneway .mega-menu__icon svg { width: 20px; height: 20px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
.hd-laneway .mega-menu__card strong { display: block; color: #20203b; font: 700 13.5px/1.3 var(--sans); }
.hd-laneway .mega-menu__card small { display: block; margin-top: 5px; color: #65657e; font: 400 12px/1.5 var(--sans); }
.hd-laneway .mega-menu__cta {
  display: flex; flex-direction: column; justify-content: space-between; gap: 24px;
  min-height: 100%; padding: 18px; border: 1px solid rgba(255,255,255,.12); border-radius: 15px;
  color: #fff; background: radial-gradient(circle at 100% 0%, #514477 0, transparent 55%), linear-gradient(145deg,#22213f,#111229);
}
.hd-laneway .mega-menu__cta small { color: #e1d7f4; font: 600 10px/1.3 var(--mono); letter-spacing: .12em; text-transform: uppercase; }
.hd-laneway .mega-menu__cta strong { display: block; margin-top: 8px; color: #fff; font: 700 20px/1.15 var(--display); }
.hd-laneway .mega-menu__cta p { margin-top: 8px; color: rgba(255,255,255,.72); font: 400 12px/1.5 var(--sans); }
.hd-laneway .mega-menu__cta a {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
  min-height: 42px; padding: 0 13px; border-radius: 10px; color: #241b31;
  background: linear-gradient(180deg,#ffd181,#ffb547); font: 700 12px/1 var(--sans);
}
.hd-laneway .mega-menu__cta a:hover { background: linear-gradient(180deg,#ffda98,#ffc36b); }
@media (max-width: 1080px) { .hd-laneway .mega-menu { display: none !important; } }
@media (max-width: 520px) {
  .hd-laneway .mega-menu__body { grid-template-columns: minmax(0,1fr); }
  .hd-laneway .mega-menu__grid { grid-template-columns: minmax(0,1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .hd-laneway .mega-menu,
  .hd-laneway .mega-menu * { transition: none !important; animation: none !important; }
}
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
.hd-laneway .title .w { display: inline-block; }
.hd-laneway .title .wi { display: inline-block; }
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
.hd-laneway.is-loading [data-in], .hd-laneway.is-loading .title .wi { opacity: 0; }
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
.hd-laneway .hero { padding: 124px 16px 0; }
.hd-laneway .title { font-size: 44px; line-height: 1.02; }
.hd-laneway .focus { -webkit-mask-image: radial-gradient(ellipse 80% 26% at 50% 27%, #000 40%, transparent 85%); mask-image: radial-gradient(ellipse 80% 26% at 50% 27%, #000 40%, transparent 85%); }
.hd-laneway .sub { font-size: 16px; }
.hd-laneway .cmd { margin-top: 26px; }
.hd-laneway .cmd textarea, .hd-laneway .ph { font-size: 14px; }
.hd-laneway .hint { display: none; }
.hd-laneway .repo { margin-right: auto; }
.hd-laneway .tour { padding: 0 12px; margin-top: 44px; }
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
`

/* static markup — the effect below brings it to life */
const MARKUP = String.raw`
<div class="laneway" id="laneway">
<section class="stage" id="stage">
  <div class="sky-wrap">
    <canvas id="city" aria-hidden="true"></canvas>
    <div class="shade"></div>
    <div class="focus"></div>
  </div>
  <div class="nav-layer">
    <header class="nav" id="nav" role="banner">
      <div class="nav-l">
        <a class="logo" href="#laneway" id="logo" aria-label="Nexora SalonOS, replay intro">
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
        <a href="/salon-os#platform" id="megaTriggerPlatform" data-mega-trigger="platform" aria-controls="megaMenu" aria-expanded="false">Platform <span class="rail-caret" aria-hidden="true"></span></a>
        <a href="/#nexora-template-library" id="megaTriggerTemplates" data-mega-trigger="templates" aria-controls="megaMenu" aria-expanded="false">Templates <span class="rail-caret" aria-hidden="true"></span></a>
        <a href="/salon-os#platform" id="megaTriggerBooking" data-mega-trigger="booking" aria-controls="megaMenu" aria-expanded="false">Booking &amp; POS <span class="rail-caret" aria-hidden="true"></span></a>
        <a href="/pricing">Pricing</a>
        <a href="/customer-app">Customer App</a>
      </nav>
      <div class="actions">
        <a class="header-whatsapp" href="https://wa.me/917852877721?text=Hi%2C%20I%20found%20your%20website%20and%20I%27d%20like%20more%20information%20about%20NEXORA%20Salon%20OS." target="_blank" rel="noopener noreferrer" data-nexora-whatsapp-cta="desktop-header" aria-label="Chat with NEXORA on WhatsApp" title="WhatsApp Support">WhatsApp</a>
        <a class="signin" href="/login">Login</a>
        <a class="sbtn sbtn-amber cta" href="/login?auth=signup"><span>Join Nexora</span><i class="chev" aria-hidden="true"></i></a>
        <button type="button" id="burger" class="burger" aria-label="Open navigation menu" aria-controls="mobileMenu" aria-expanded="false"><span></span><span></span><span></span></button>
      </div>
      <nav class="mobile-menu" id="mobileMenu" aria-label="Mobile navigation" hidden>
        <a href="/salon-os#platform">Platform</a>
        <a href="/#nexora-template-library">Templates</a>
        <a href="/salon-os#platform">Booking &amp; POS</a>
        <a href="/pricing">Pricing</a>
        <a href="/customer-app">Customer App</a>
        <div class="mobile-menu-actions">
          <a class="mobile-login" href="/login">Login</a>
          <a class="mobile-join" href="/login?auth=signup">Join Nexora <span aria-hidden="true">»</span></a>
        </div>
      </nav>
      <noscript>
        <nav class="mobile-menu mobile-menu--noscript" aria-label="Mobile navigation">
          <a href="/salon-os#platform">Platform</a>
          <a href="/#nexora-template-library">Templates</a>
          <a href="/salon-os#platform">Booking &amp; POS</a>
          <a href="/pricing">Pricing</a>
          <a href="/customer-app">Customer App</a>
          <div class="mobile-menu-actions">
            <a class="mobile-login" href="/login">Login</a>
            <a class="mobile-join" href="/login?auth=signup">Join Nexora <span aria-hidden="true">»</span></a>
          </div>
        </nav>
      </noscript>
    </header>
    <div class="mega-menu" id="megaMenu" role="region" aria-label="Primary navigation details" aria-hidden="true" hidden>
      <div class="mega-menu__top">
        <div><span class="mega-menu__eyebrow">Explore NEXORA</span><h2 class="mega-menu__title" id="megaMenuTitle">Platform</h2></div>
        <button type="button" class="mega-menu__close" id="megaMenuClose" aria-label="Close navigation menu">×</button>
      </div>
      <section class="mega-menu__panel" data-mega-panel="platform" aria-label="Platform links" hidden>
        <div class="mega-menu__body">
          <div class="mega-menu__grid">
            <a class="mega-menu__card" href="/salon-os#platform"><span class="mega-menu__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 5.5h16v14H4zM8 3v5M16 3v5M4 10h16M8 14h3M8 17h6"/></svg></span><span><strong>Salon Management Software</strong><small>Explore salon operations, staff, customer records and management tools.</small></span></a>
            <a class="mega-menu__card" href="/#nexora-template-library"><span class="mega-menu__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/></svg></span><span><strong>Salon Website Builder</strong><small>Browse the existing salon templates and preview the designs.</small></span></a>
            <a class="mega-menu__card" href="/customer-app"><span class="mega-menu__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="19" rx="2"/><path d="M10 5h4M11 18.5h2"/></svg></span><span><strong>Customer App</strong><small>Open the customer booking app and its salon discovery experience.</small></span></a>
          </div>
          <aside class="mega-menu__cta"><div><small>One connected workspace</small><strong>Bring your salon online.</strong><p>Start with your website and explore the SalonOS tools.</p></div><a href="/login?auth=signup">Join Nexora <span aria-hidden="true">→</span></a></aside>
        </div>
      </section>
      <section class="mega-menu__panel" data-mega-panel="templates" aria-label="Template links" hidden>
        <div class="mega-menu__body">
          <div class="mega-menu__grid">
            <a class="mega-menu__card" href="/#nexora-template-library"><span class="mega-menu__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 4v5M16 4v5M7 14h4M7 17h7"/></svg></span><span><strong>Browse 16 Templates</strong><small>Explore the salon and beauty website designs already on the homepage.</small></span></a>
            <a class="mega-menu__card" href="/#nexora-template-library"><span class="mega-menu__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.5"/></svg></span><span><strong>Preview the Library</strong><small>Open the template library and inspect a design before signup.</small></span></a>
          </div>
          <aside class="mega-menu__cta"><div><small>Website setup</small><strong>Choose a design to get started.</strong><p>Browse the library first; create an account when you are ready.</p></div><a href="/#nexora-template-library">Browse templates <span aria-hidden="true">→</span></a></aside>
        </div>
      </section>
      <section class="mega-menu__panel" data-mega-panel="booking" aria-label="Booking and point of sale links" hidden>
        <div class="mega-menu__body">
          <div class="mega-menu__grid">
            <a class="mega-menu__card" href="/salon-os#platform"><span class="mega-menu__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 9h18M8 13h3M8 17l2 2 5-5"/></svg></span><span><strong>Online Booking</strong><small>See the booking and appointment management tools in SalonOS.</small></span></a>
            <a class="mega-menu__card" href="/salon-os#platform"><span class="mega-menu__icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M6 15h4"/></svg></span><span><strong>POS &amp; Billing</strong><small>Explore salon billing and point-of-sale capabilities.</small></span></a>
          </div>
          <aside class="mega-menu__cta"><div><small>Salon operations</small><strong>Manage bookings and billing in one place.</strong><p>Review the platform overview and compare the available plans.</p></div><a href="/pricing">View pricing <span aria-hidden="true">→</span></a></aside>
        </div>
      </section>
    </div>
  </div>
  <div class="hero" id="hero">
    <h2 class="title" id="title">
      <span class="t-soft">All-in-one salon</span>
      <span class="t-strong">management for India.</span>
    </h2>
    <p class="sub" data-in>Nexora SalonOS: multi-tenant management, white-label storefronts, Razorpay deposits, walk-in queues and automated WhatsApp &amp; email reminders. Jaipur, Rajasthan · nexorasalon.online · INR / ₹ · +91 support.</p>
    <form class="cmd" id="cmd" data-in autocomplete="off">
      <div class="cmd-top">
        <span class="prompt">$</span>
        <div class="cmd-field">
          <textarea id="cmdInput" rows="2" spellcheck="false" aria-label="Try a Nexora SalonOS demo command"></textarea>
          <span class="ph" id="ph" aria-hidden="true"></span>
        </div>
      </div>
      <div class="cmd-bar">
        <button type="button" class="repo" id="repo">
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="4" cy="3.5" r="1.7"/><circle cx="4" cy="12.5" r="1.7"/><circle cx="12" cy="6" r="1.7"/><path d="M4 5.2v5.6M12 7.7c0 2.2-3 2.6-6.6 4"/></svg>
          <span id="repoName">nexora-salonos/jaipur-flagship</span><i>▾</i>
        </button>
        <span class="hint"><kbd>↵</kbd> for demo</span>
        <button type="submit" class="sbtn sbtn-amber go" id="go"><span>Run demo</span><i class="chev"></i></button>
      </div>
    </form>
  </div>
  <section class="tour" id="tour" data-in>
    <div class="tabs" id="tabs" role="tablist" aria-label="SalonOS platform features" style="grid-template-columns: repeat(4, minmax(0, 1fr))">
      <button type="button" class="tab is-on" id="laneway-tab-0" data-tab="0" role="tab" aria-selected="true" aria-controls="laneway-panel-0" tabindex="0"><b class="tab-bar"></b>Storefronts &amp; Templates</button>
      <button type="button" class="tab" id="laneway-tab-1" data-tab="1" role="tab" aria-selected="false" aria-controls="laneway-panel-1" tabindex="-1"><b class="tab-bar"></b>Appointments &amp; Queue</button>
      <button type="button" class="tab" id="laneway-tab-2" data-tab="2" role="tab" aria-selected="false" aria-controls="laneway-panel-2" tabindex="-1"><b class="tab-bar"></b>Billing &amp; Deposits</button>
      <button type="button" class="tab" id="laneway-tab-3" data-tab="3" role="tab" aria-selected="false" aria-controls="laneway-panel-3" tabindex="-1"><b class="tab-bar"></b>Automations</button>
    </div>
    <div class="panels">
      <article class="panel is-on" id="laneway-panel-0" data-panel="0" role="tabpanel" aria-labelledby="laneway-tab-0" aria-hidden="false" tabindex="0">
        <div class="p-copy">
          <span class="p-kicker">01 / Storefronts &amp; Templates</span>
          <h2>16 white-label salon themes</h2>
          <ul>
            <li>Choose a salon theme and customise your storefront</li>
            <li>Share your salon booking link with customers</li>
            <li>Show services, staff, prices and available appointments</li>
          </ul>
          <a class="sbtn sbtn-ink p-btn" href="/#nexora-template-library"><span>Explore 16 templates</span><i class="chev"></i></a>
        </div>
        <div class="win">
          <div class="win-bar"><span class="crumb">Nexora <s>/</s> SalonOS <s>/</s> <b>storefronts</b></span><span class="env"><span class="dot"></span>demo</span></div>
          <div class="win-body pv">
            <div class="pv-head">
              <span class="av" style="--hue: 18">MK</span>
              <div class="pv-txt">
                <div class="pv-title"><span class="pr-num">#482</span> <span id="prTitle">demo: salon storefront</span></div>
                <div class="pv-meta"><code id="prBranch">jaipur-flagship</code> <span>→</span> <code>nexora-salonos</code> <span class="sep">·</span> a91f3c2</div>
              </div>
              <span class="pill ok">Ready</span>
            </div>
            <div class="pv-grid">
              <div class="browser">
                <div class="b-bar">
                  <svg viewBox="0 0 12 12" aria-hidden="true"><rect x="2.5" y="5.5" width="7" height="5" rx="1.2"/><path d="M4 5.5V4a2 2 0 0 1 4 0v1.5"/></svg>
                  <span class="b-url" id="prUrl">nexorasalon.online</span>
                  <a href="/#nexora-template-library" class="open">Open ↗</a>
                </div>
                <div class="shop">
                  <div class="shop-nav"><b>NEXORA</b><span>Services</span><span>Staff</span><span class="bag">Booking (1)</span></div>
                  <div class="shop-main">
                    <div class="shop-prod"><div class="shoe" hidden></div><span>Haircut &amp; styling</span><em>₹840.00</em></div>
                    <div class="shop-pay">
                      <b>Booking demo</b>
                      <label>Email<span>demo@example.invalid</span></label>
                      <label>Payment<span>UPI demo</span></label>
                      <label>Salon<span>Jaipur, Rajasthan</span></label>
                      <i>Pay ₹840.00</i>
                    </div>
                  </div>
                </div>
              </div>
              <div class="checks">
                <div class="ck"><b></b><span>Theme</span><em>18.4s</em></div>
                <div class="ck"><b></b><span>Services</span><em>212 ✓</em></div>
                <div class="ck"><b></b><span>Booking</span><em>98</em></div>
                <div class="ck"><b></b><span>Branch</span><em>0.8s</em></div>
              </div>
            </div>
            <ol class="log" id="log">
              <li><b>✓</b> Opened demo for <span class="lb">jaipur-flagship</span><em>0.6s</em></li>
              <li><b>✓</b> Loaded salon theme<em>3.1s</em></li>
              <li><b>✓</b> Loaded services and staff<em>18.4s</em></li>
              <li><b>✓</b> Prepared sample booking slots<em>0.8s</em></li>
              <li class="ok"><b>●</b> Storefront demo ready</li>
            </ol>
          </div>
        </div>
      </article>
      <article class="panel" id="laneway-panel-1" data-panel="1" role="tabpanel" aria-labelledby="laneway-tab-1" aria-hidden="true" tabindex="0" hidden>
        <div class="p-copy">
          <span class="p-kicker">02 / Appointments &amp; Queue</span>
          <h2>Appointments and walk-in queues</h2>
          <ul>
            <li>Manage bookings and walk-ins together</li>
            <li>Separate barber and manager logins</li>
            <li>Track the appointment queue by salon branch</li>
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
            <li>Collect online booking deposits through Razorpay</li>
            <li>Support UPI and track INR transactions</li>
            <li>Review payment and billing records by branch</li>
          </ul>
          <a class="sbtn sbtn-ink p-btn" href="/salon-os#platform"><span>Explore billing &amp; POS</span><i class="chev"></i></a>
        </div>
        <div class="win">
          <div class="win-bar"><span class="crumb">Nexora <s>/</s> SalonOS <s>/</s> <b>billing demo</b></span><span class="env"><span class="dot"></span>sample ledger</span></div>
          <div class="win-body lgv">
            <div class="q"><svg viewBox="0 0 12 12" aria-hidden="true"><circle cx="5" cy="5" r="3.4"/><path d="m7.6 7.6 2.6 2.6"/></svg><code>branch:jaipur-flagship currency:INR</code></div>
            <div class="hist" id="hist"></div>
            <div class="ll"><time>14:02:11.204</time><span class="lv w">WARN</span><code>Booking deposit</code><span>Demo · Razorpay checkout</span></div>
            <div class="ll"><time>14:02:13.880</time><span class="lv e">ERR</span><code>UPI checkout</code><span>Demo · awaiting confirmation</span></div>
            <div class="ll"><time>14:02:13.881</time><span class="lv i">INFO</span><code>a91f3c2</code><span>Demo · payment reference</span></div>
            <div class="ll"><time>14:02:19.017</time><span class="lv w">WARN</span><code>Payment status</code><span>Demo · verify payment</span></div>
            <div class="ll"><time>14:02:24.392</time><span class="lv i">INFO</span><code>Ledger entry</code><span>Demo · ₹840.00 service total</span></div>
            <div class="ll"><time>14:02:31.655</time><span class="lv i">INFO</span><code>receipt</code><span>Demo · receipt ready</span></div>
          </div>
        </div>
      </article>
      <article class="panel" id="laneway-panel-3" data-panel="3" role="tabpanel" aria-labelledby="laneway-tab-3" aria-hidden="true" tabindex="0" hidden>
        <div class="p-copy">
          <span class="p-kicker">04 / Automations</span>
          <h2>WhatsApp and email booking alerts</h2>
          <ul>
            <li>Automate appointment confirmations</li>
            <li>Send booking reminders by WhatsApp and email</li>
            <li>Keep customers and salon staff informed</li>
          </ul>
          <a class="sbtn sbtn-ink p-btn" href="/salon-os#platform"><span>Explore automations</span><i class="chev"></i></a>
        </div>
        <div class="win">
          <div class="win-bar"><span class="crumb">Nexora <s>/</s> SalonOS <s>/</s> <b>automations</b></span><span class="env"><span class="dot"></span>nexora-salonos.demo</span></div>
          <div class="win-body crv">
            <div class="job"><div><code>booking-reminders</code><em>0 2 * * * · daily 02:00</em></div><div class="runs" data-runs="11111111111101"></div></div>
            <div class="job"><div><code>whatsapp-alerts</code><em>*/15 * * * * · every 15 min</em></div><div class="runs" data-runs="11111111111111"></div></div>
            <div class="job"><div><code>email-confirmations</code><em>0 */6 * * * · every 6 h</em></div><div class="runs" data-runs="11011111111111"></div></div>
<pre class="code"><span class="c"># nexora-salonos.demo</span>
[[reminder-demo]]
name     = <span class="s">"booking-reminders"</span>
schedule = <span class="s">"0 2 * * *"</span>
run      = <span class="s">"nexora-salonos demo reminders"</span>
retries  = <span class="n">3</span></pre>
          </div>
        </div>
      </article>
      <article class="panel" hidden data-panel="4">
        <div class="p-copy">
          <span class="p-kicker">04 / Branch Overview</span>
          <h2>Manage your Jaipur salon branches</h2>
          <ul>
            <li>Organise your salons in one workspace</li>
            <li>View appointments by location</li>
            <li>Manage branch staff and availability</li>
          </ul>
          <a class="sbtn sbtn-ink p-btn" href="/salon-os#platform"><span>Explore branch management</span><i class="chev"></i></a>
        </div>
        <div class="win">
          <div class="win-bar"><span class="crumb">Nexora <s>/</s> SalonOS <s>/</s> <b>branches</b></span><span class="env"><span class="dot"></span>Jaipur demo</span></div>
          <div class="win-body egv">
            <div class="kpis"><div><em>bookings</em><b>21</b></div><div><em>visits</em><b>64</b></div><div><em>sample</em><b>94.2%</b></div></div>
            <div class="er th"><span>branch</span><span>queue</span><span>booked</span><span>visits</span></div>
            <div class="er"><span><code>JPR</code>Flagship</span><b style="--w:72%"></b><em>14 ms</em><em>41 ms</em></div>
            <div class="er"><span><code>CS</code>C-Scheme</span><b style="--w:88%"></b><em>17 ms</em><em>48 ms</em></div>
            <div class="er"><span><code>VL</code>Vaishali</span><b style="--w:34%"></b><em>26 ms</em><em>77 ms</em></div>
            <div class="er"><span><code>MN</code>Malviya Nagar</span><b style="--w:46%"></b><em>22 ms</em><em>69 ms</em></div>
            <div class="er"><span><code>JT</code>Jhotwara</span><b style="--w:21%"></b><em>29 ms</em><em>83 ms</em></div>
          </div>
        </div>
      </article>
      <article class="panel" hidden data-panel="5">
        <div class="p-copy">
          <span class="p-kicker">06 / Booking Alerts</span>
          <h2>Booking notifications at a glance</h2>
          <ul>
            <li>Review sample booking notifications</li>
            <li>Track confirmation and reminder status</li>
            <li>See WhatsApp and email alerts for your appointments</li>
          </ul>
          <a class="sbtn sbtn-ink p-btn" href="/salon-os#platform"><span>Explore booking alerts</span><i class="chev"></i></a>
        </div>
        <div class="win">
          <div class="win-bar"><span class="crumb">Nexora <s>/</s> SalonOS <s>/</s> <b>booking alerts</b></span><span class="env"><span class="dot"></span>demo</span></div>
          <div class="win-body demo-rb">
            <div class="rb now"><span class="node"></span><code>d_7741</code><span class="rb-msg">demo: salon storefront<small>jaipur-flagship · 12 min ago</small></span><em>selected</em></div>
            <div class="rb"><span class="node"></span><code>d_7738</code><span class="rb-msg">Booking confirmed<small>c-scheme-studio · 3 h ago</small></span><button type="button">View demo</button></div>
            <div class="rb"><span class="node"></span><code>d_7731</code><span class="rb-msg">WhatsApp reminder<small>vaishali-lounge · yesterday</small></span><button type="button">View demo</button></div>
            <div class="rb"><span class="node"></span><code>d_7724</code><span class="rb-msg">Email confirmation<small>jaipur-flagship · 2 days ago</small></span><button type="button">View demo</button></div>
            <div class="rb"><span class="node"></span><code>d_7716</code><span class="rb-msg">Appointment updated<small>c-scheme-studio · 3 days ago</small></span><button type="button">View demo</button></div>
          </div>
        </div>
      </article>
    </div>
  </section>
</section>
</div>
`

export default function DeployPlatformHeaderLaneway() {
  // bumping the key remounts the hero, which replays its intro
  const [run, setRun] = useState(0)
  return <Scene key={run} onReplay={() => setRun((n) => n + 1)} />
}

function Scene({ onReplay }: { onReplay: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    FONTS.forEach((href) => {
      if (document.querySelector(`link[href="${href}"]`)) return
      const l = document.createElement('link')
      l.rel = 'stylesheet'; l.href = href
      document.head.appendChild(l)
    })
    if (!ref.current) return
    return runHero(ref.current, onReplay)
  }, [])
  return (
    <>
      <style>{CSS}</style>
      <div ref={ref} className="hd-laneway is-loading" dangerouslySetInnerHTML={{ __html: MARKUP }} />
    </>
  )
}

/* =====================================================================
   The hero's original scripts, run against this component only. `document`
   and `window` below are thin wrappers: queries stay inside the hero, the
   old <html>/<body> is this component's root, and every listener, timer and
   animation frame is released when the component unmounts.
   ===================================================================== */
function runHero(rootEl: HTMLDivElement, onReplay: () => void) {
  let alive = true
  const cleanups: Array<() => void> = [], timers = new Set<ReturnType<typeof globalThis.setTimeout> | number>()
  const G = globalThis, D = G.document
  const __replay = () => { G.scrollTo(0, 0); onReplay() }
  const addEventListener = (t: string, f: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) => { G.addEventListener(t, f, o); cleanups.push(() => G.removeEventListener(t, f, o)) }
  const removeEventListener = (t: string, f: EventListenerOrEventListenerObject, o?: boolean | EventListenerOptions) => G.removeEventListener(t, f, o)
  const requestAnimationFrame = (f: FrameRequestCallback) => (alive ? G.requestAnimationFrame(f) : 0)
  const cancelAnimationFrame = (id: number) => G.cancelAnimationFrame(id)
  const setTimeout = (f: () => void, ms: number) => { const id = G.setTimeout(() => { timers.delete(id); if (alive) f() }, ms); timers.add(id); return id }
  const setInterval = (f: () => void, ms: number) => { const id = G.setInterval(() => { if (alive) f() }, ms); timers.add(id); return id }
  const clearTimeout = (id: ReturnType<typeof globalThis.setTimeout> | number) => { timers.delete(id); G.clearTimeout(id) }
  const clearInterval = (id: ReturnType<typeof globalThis.setInterval>) => { timers.delete(id); G.clearInterval(id) }
  const isRootSel = (s: string) => /^\s*(html|body|:root)\s*$/.test(s)
  const document = new Proxy(D, {
    get(t, k) {
      switch (k) {
        case 'documentElement': case 'body': return rootEl
        case 'querySelector': return (s: string) => (isRootSel(s) ? rootEl : rootEl.querySelector(s))
        case 'querySelectorAll': return (s: string) => rootEl.querySelectorAll(s)
        case 'getElementById': return (id: string) => rootEl.querySelector('#' + CSS_ESCAPE(id))
        case 'getElementsByClassName': return (c: string) => rootEl.getElementsByClassName(c)
        case 'getElementsByTagName': return (n: string) => rootEl.getElementsByTagName(n)
        case 'addEventListener': return (ty: string, f: EventListenerOrEventListenerObject, o?: boolean | AddEventListenerOptions) => { t.addEventListener(ty, f, o); cleanups.push(() => t.removeEventListener(ty, f, o)) }
        case 'createElement': return (tag: string, o?: ElementCreationOptions) => { const el = t.createElement(tag, o); if (el instanceof HTMLImageElement) el.crossOrigin = 'anonymous'; return el }
      }
      const v = Reflect.get(t, k)
      return typeof v === 'function' ? v.bind(t) : v
    },
  })
  const LIBS = { gsap }
  const window = new Proxy(G, {
    get(t, k) {
      if (k === 'gsap') return LIBS.gsap
      switch (k) {
        case 'document': return document
        case 'addEventListener': return addEventListener
        case 'removeEventListener': return removeEventListener
        case 'requestAnimationFrame': return requestAnimationFrame
        case 'setTimeout': return setTimeout
        case 'setInterval': return setInterval
        case 'clearTimeout': return clearTimeout
        case 'clearInterval': return clearInterval
      }
      const v = Reflect.get(t, k)
      return typeof v === 'function' && /^[a-z]/.test(String(k)) ? v.bind(t) : v
    },
    set(t, k, v) { return Reflect.set(t, k, v) },
  })
  const self = window
  // CDN images are CORS-enabled: ask for it so canvases/WebGL can read them
  const Image = function (w?: number, h?: number) { const i = new G.Image(w, h); i.crossOrigin = 'anonymous'; return i }
  const CSS_ESCAPE = (s: string) => (G.CSS && G.CSS.escape ? G.CSS.escape(s) : s);
  ;

  /* classic (non-module) scripts share this scope, like globals on a page */

  ;
  const $ = <T extends HTMLElement = HTMLElement>(selector: string, root: ParentNode = document): T => {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`Missing Laneway element: ${selector}`);
    return element;
  };
  const $$ = (selector: string, root: ParentNode = document): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(selector)];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- accessible mobile navigation ---------- */
  const nav = $('#nav');
  const burger = $<HTMLButtonElement>('.burger');
  const mobileMenu = $('#mobileMenu');
  // Use the live viewport width for the same inclusive breakpoint as the CSS.
  // This avoids a stale MediaQueryList snapshot when the page is resized/reloaded
  // between responsive browser checks.
  const isMobileNavigationViewport = () => window.innerWidth <= 1080;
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

  /* ---------- origin-aware desktop mega menu ---------- */
  const megaMenu = $('#megaMenu');
  const megaMenuTitle = $('#megaMenuTitle');
  const megaMenuClose = $<HTMLButtonElement>('#megaMenuClose');
  const megaTriggers = Array.from(rootEl.querySelectorAll<HTMLAnchorElement>('[data-mega-trigger]'));
  const megaPanels = Array.from(megaMenu.querySelectorAll<HTMLElement>('[data-mega-panel]'));
  let activeMegaTrigger: HTMLAnchorElement | null = null;
  let megaPositionFrame = 0;
  let megaCloseTimer: ReturnType<typeof globalThis.setTimeout> | number = 0;
  let megaHideTimer: ReturnType<typeof globalThis.setTimeout> | number = 0;
  const megaTriggerCleanups: Array<() => void> = [];
  const isDesktopMegaMenuViewport = () => window.innerWidth > 1080;
  const clearMegaCloseTimer = () => { if (megaCloseTimer) clearTimeout(megaCloseTimer); megaCloseTimer = 0; };
  const clearMegaHideTimer = () => { if (megaHideTimer) clearTimeout(megaHideTimer); megaHideTimer = 0; };
  function positionMegaMenu() {
    if (!activeMegaTrigger || megaMenu.hidden || !isDesktopMegaMenuViewport()) return;
    const triggerRect = activeMegaTrigger.getBoundingClientRect();
    // The component scopes documentElement to its own root, so only window
    // dimensions represent the visible viewport for fixed menu placement.
    const viewportWidth = window.innerWidth || rootEl.clientWidth;
    const viewportHeight = window.innerHeight || rootEl.clientHeight;
    const safe = 12;
    megaMenu.style.maxHeight = `min(560px, ${Math.max(180, viewportHeight - (safe * 2))}px)`;
    // offsetWidth/Height are untransformed, so the entrance scale does not
    // skew the viewport-space placement calculation.
    const initialWidth = Math.min(megaMenu.offsetWidth || 760, viewportWidth - (safe * 2));
    const initialHeight = Math.min(megaMenu.offsetHeight || 260, viewportHeight - (safe * 2));
    const belowSpace = viewportHeight - triggerRect.bottom - safe - 4;
    const aboveSpace = triggerRect.top - safe - 4;
    const placeAbove = belowSpace < initialHeight && aboveSpace > belowSpace;
    const availableHeight = Math.max(180, placeAbove ? aboveSpace : belowSpace);
    megaMenu.style.maxHeight = `${Math.min(560, availableHeight)}px`;
    const panelWidth = Math.min(megaMenu.offsetWidth || initialWidth, viewportWidth - (safe * 2));
    const panelHeight = Math.min(megaMenu.offsetHeight || initialHeight, availableHeight);
    const left = Math.max(safe, Math.min(triggerRect.left + (triggerRect.width / 2) - (panelWidth / 2), viewportWidth - panelWidth - safe));
    const top = placeAbove
      ? Math.max(safe, triggerRect.top - panelHeight - 10)
      : Math.min(viewportHeight - panelHeight - safe, triggerRect.bottom + 10);
    megaMenu.style.left = `${left}px`;
    megaMenu.style.top = `${top}px`;
    megaMenu.style.setProperty('--mega-origin-x', `${triggerRect.left + (triggerRect.width / 2) - left}px`);
    megaMenu.style.setProperty('--mega-origin-y', `${triggerRect.top + (triggerRect.height / 2) - top}px`);
    megaMenu.dataset.placement = placeAbove ? 'above' : 'below';
  }
  function requestMegaMenuPosition() {
    if (megaPositionFrame) cancelAnimationFrame(megaPositionFrame);
    megaPositionFrame = requestAnimationFrame(() => { megaPositionFrame = 0; positionMegaMenu(); });
  }
  function closeMegaMenu(restoreFocus = false) {
    clearMegaCloseTimer();
    if (!activeMegaTrigger) return;
    const previousTrigger = activeMegaTrigger;
    activeMegaTrigger = null;
    megaTriggers.forEach((trigger) => trigger.setAttribute('aria-expanded', 'false'));
    megaMenu.setAttribute('aria-hidden', 'true');
    megaMenu.classList.remove('is-visible');
    megaMenu.classList.add('is-closing');
    clearMegaHideTimer();
    megaHideTimer = setTimeout(() => {
      megaHideTimer = 0;
      if (activeMegaTrigger) return;
      megaMenu.hidden = true;
      megaMenu.classList.remove('is-closing');
    }, reduced ? 0 : 190);
    if (restoreFocus && previousTrigger.isConnected) previousTrigger.focus({ preventScroll: true });
  }
  function openMegaMenu(trigger: HTMLAnchorElement, focusTarget: 'first' | 'last' | 'none' = 'none') {
    if (!isDesktopMegaMenuViewport()) return;
    clearMegaCloseTimer();
    clearMegaHideTimer();
    const key = trigger.dataset.megaTrigger || '';
    const changedTrigger = activeMegaTrigger !== trigger;
    activeMegaTrigger = trigger;
    megaTriggers.forEach((candidate) => candidate.setAttribute('aria-expanded', String(candidate === trigger)));
    megaPanels.forEach((panel) => { panel.hidden = panel.dataset.megaPanel !== key; });
    megaMenuTitle.textContent = trigger.dataset.megaTriggerLabel || trigger.textContent?.replace(/[⌄⌃]/g, '').trim() || 'Explore NEXORA';
    megaMenu.setAttribute('aria-label', `${megaMenuTitle.textContent} navigation`);
    megaMenu.setAttribute('aria-hidden', 'false');
    megaMenu.hidden = false;
    megaMenu.classList.remove('is-closing');
    if (changedTrigger) {
      megaMenu.classList.remove('is-visible');
      requestAnimationFrame(() => {
        if (!activeMegaTrigger || activeMegaTrigger !== trigger) return;
        positionMegaMenu();
        megaMenu.classList.add('is-visible');
        if (focusTarget !== 'none') {
          const links = megaMenu.querySelectorAll<HTMLAnchorElement>('[data-mega-panel]:not([hidden]) a[href]');
          links[focusTarget === 'last' ? links.length - 1 : 0]?.focus({ preventScroll: true });
        }
      });
    } else {
      positionMegaMenu();
      megaMenu.classList.add('is-visible');
      if (focusTarget !== 'none') {
        const links = megaMenu.querySelectorAll<HTMLAnchorElement>('[data-mega-panel]:not([hidden]) a[href]');
        links[focusTarget === 'last' ? links.length - 1 : 0]?.focus({ preventScroll: true });
      }
    }
  }
  function toggleMegaMenu(trigger: HTMLAnchorElement, focusTarget: 'first' | 'last' | 'none' = 'none') {
    if (activeMegaTrigger === trigger) closeMegaMenu(false);
    else openMegaMenu(trigger, focusTarget);
  }
  const scheduleMegaMenuClose = () => {
    clearMegaCloseTimer();
    megaCloseTimer = setTimeout(() => {
      megaCloseTimer = 0;
      const focused = document.activeElement;
      if (activeMegaTrigger && (megaMenu.contains(focused) || activeMegaTrigger === focused)) return;
      closeMegaMenu(false);
    }, 180);
  };
  megaTriggers.forEach((trigger, index) => {
    const onTriggerClick = (event: MouseEvent) => {
      if (!isDesktopMegaMenuViewport()) return;
      event.preventDefault();
      toggleMegaMenu(trigger);
    };
    const onTriggerKeyDown = (event: KeyboardEvent) => {
      if (!isDesktopMegaMenuViewport()) return;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        openMegaMenu(trigger, 'first');
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        openMegaMenu(trigger, 'last');
      } else if (event.key === ' ') {
        event.preventDefault();
        toggleMegaMenu(trigger, 'first');
      } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        const delta = event.key === 'ArrowRight' ? 1 : -1;
        const next = megaTriggers[(index + delta + megaTriggers.length) % megaTriggers.length];
        const wasOpen = Boolean(activeMegaTrigger);
        next.focus();
        if (wasOpen) requestAnimationFrame(() => openMegaMenu(next));
      } else if (event.key === 'Home' || event.key === 'End') {
        event.preventDefault();
        const wasOpen = Boolean(activeMegaTrigger);
        const destination = megaTriggers[event.key === 'Home' ? 0 : megaTriggers.length - 1];
        destination.focus();
        if (wasOpen) requestAnimationFrame(() => openMegaMenu(destination));
      } else if (event.key === 'Escape' && activeMegaTrigger) {
        event.preventDefault();
        closeMegaMenu(true);
      }
    };
    const onTriggerPointerEnter = () => clearMegaCloseTimer();
    const onTriggerPointerLeave = () => { if (activeMegaTrigger === trigger) scheduleMegaMenuClose(); };
    trigger.addEventListener('click', onTriggerClick);
    trigger.addEventListener('keydown', onTriggerKeyDown);
    trigger.addEventListener('pointerenter', onTriggerPointerEnter);
    trigger.addEventListener('pointerleave', onTriggerPointerLeave);
    megaTriggerCleanups.push(() => {
      trigger.removeEventListener('click', onTriggerClick);
      trigger.removeEventListener('keydown', onTriggerKeyDown);
      trigger.removeEventListener('pointerenter', onTriggerPointerEnter);
      trigger.removeEventListener('pointerleave', onTriggerPointerLeave);
    });
  });
  const onMegaMenuPointerEnter = () => clearMegaCloseTimer();
  const onMegaMenuPointerLeave = () => scheduleMegaMenuClose();
  const onMegaMenuFocusOut = () => {
    requestAnimationFrame(() => {
      if (!activeMegaTrigger) return;
      const focused = document.activeElement;
      if (!megaMenu.contains(focused) && focused !== activeMegaTrigger) closeMegaMenu(false);
    });
  };
  const onMegaMenuCloseClick = () => closeMegaMenu(true);
  const onMegaMenuOutsidePointerDown = (event: PointerEvent) => {
    if (!activeMegaTrigger || !(event.target instanceof Node)) return;
    if (!megaMenu.contains(event.target) && !activeMegaTrigger.contains(event.target)) closeMegaMenu(false);
  };
  const onMegaMenuFocusIn = (event: FocusEvent) => {
    if (!activeMegaTrigger || !(event.target instanceof Node)) return;
    if (!megaMenu.contains(event.target) && !activeMegaTrigger.contains(event.target)) closeMegaMenu(false);
  };
  const onMegaMenuEscape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !activeMegaTrigger) return;
    event.preventDefault();
    event.stopPropagation();
    closeMegaMenu(true);
  };
  const onMegaMenuViewportChange = () => {
    if (!isDesktopMegaMenuViewport()) closeMegaMenu(false);
    else requestMegaMenuPosition();
  };
  megaMenu.addEventListener('pointerenter', onMegaMenuPointerEnter);
  megaMenu.addEventListener('pointerleave', onMegaMenuPointerLeave);
  megaMenu.addEventListener('focusout', onMegaMenuFocusOut);
  megaMenuClose.addEventListener('click', onMegaMenuCloseClick);
  document.addEventListener('pointerdown', onMegaMenuOutsidePointerDown, true);
  document.addEventListener('focusin', onMegaMenuFocusIn, true);
  document.addEventListener('keydown', onMegaMenuEscape, true);
  window.addEventListener('resize', onMegaMenuViewportChange);
  window.addEventListener('scroll', requestMegaMenuPosition, { capture: true, passive: true });
  cleanups.push(() => {
    megaTriggerCleanups.forEach((cleanup) => cleanup());
    megaMenu.removeEventListener('pointerenter', onMegaMenuPointerEnter);
    megaMenu.removeEventListener('pointerleave', onMegaMenuPointerLeave);
    megaMenu.removeEventListener('focusout', onMegaMenuFocusOut);
    megaMenuClose.removeEventListener('click', onMegaMenuCloseClick);
    document.removeEventListener('pointerdown', onMegaMenuOutsidePointerDown, true);
    document.removeEventListener('focusin', onMegaMenuFocusIn, true);
    document.removeEventListener('keydown', onMegaMenuEscape, true);
    window.removeEventListener('resize', onMegaMenuViewportChange);
    window.removeEventListener('scroll', requestMegaMenuPosition, true);
    clearMegaCloseTimer();
    clearMegaHideTimer();
    if (megaPositionFrame) cancelAnimationFrame(megaPositionFrame);
  });

  /* ---------- tabs ---------- */
  const tabs = $$('.tab');
  const panels = tabs.map((tab) => { const id = tab.getAttribute('aria-controls'); return id ? document.getElementById(id) : null; });
  let tabI = 0, tabTween: gsap.core.Tween | null = null, autoplay = true;
  function selectTab(i: number, stopAuto = false) {
    tabI = Math.min(Math.max(Number(i) || 0, 0), tabs.length - 1);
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
    if (stopAuto) { autoplay = false; tabTween && tabTween.kill(); gsap.set($$('.tab-bar'), { scaleX: 0 }); }
    else if (autoplay) runBar();
  }
  function runBar() {
    tabTween && tabTween.kill();
    gsap.set($$('.tab-bar'), { scaleX: 0 });
    if (reduced) return;
    tabTween = gsap.to(tabs[tabI].querySelector('.tab-bar'), { scaleX: 1, duration: 6, ease: 'none', onComplete: () => selectTab((tabI + 1) % tabs.length) });
  }
  function startTabs() { if (autoplay) runBar(); }
  tabs.forEach((t, k) => {
    const onTabClick = () => selectTab(k, true);
    const onTabKeyDown = (event: KeyboardEvent) => {
      let next = -1;
      if (event.key === 'ArrowRight') next = (k + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') next = (k - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') next = 0;
      else if (event.key === 'End') next = tabs.length - 1;
      if (next < 0) return;
      event.preventDefault();
      selectTab(next, true);
      tabs[next].focus();
    };
    t.addEventListener('click', onTabClick);
    t.addEventListener('keydown', onTabKeyDown);
    cleanups.push(() => {
      t.removeEventListener('click', onTabClick);
      t.removeEventListener('keydown', onTabKeyDown);
    });
  });
  cleanups.push(() => tabTween && tabTween.kill());

  // Controls must be interactive before the dynamically imported WebGL engine resolves.
  burger.disabled = false;
  rootEl.setAttribute('data-laneway-controls-ready', '');
  cleanups.push(() => {
    burger.disabled = true;
    rootEl.removeAttribute('data-laneway-controls-ready');
  });

  const modules = [
      async () => {
        // The decorative moving city is optional. Reduced-motion visitors
        // retain the existing CSS sky and interactive demo without a WebGL
        // render loop, shader compilation or a Three.js download.
        const THREE = reduced ? null : await import('three').catch(() => null);
        if (!alive) return;
        const __m_city = THREE ? ((THREE: typeof import('three')) => {
        /* Laneway — city.js
         * The code-built background: a dusk avenue the camera drives down forever.
         *
         * How the endless drive works
         *  - The city is periodic: NB blocks of BLOCK units make one period L. Every building,
         *    lamp and sign is generated for one period and placed twice (z and z - L). The camera
         *    moves along -z and jumps back by L when it passes -L, which looks identical, and the
         *    distance fog is fully opaque long before the end of the second copy.
         *  - Horizon cumulus live in the sky shader in direction space (at infinity). Fog blends far
         *    geometry into the exact sky behind it, clouds included, so nothing cuts through them.
         *  - Nothing is textured except the street signs (canvas). Windows, storefronts, outlines,
         *    road markings, light bands and clouds are all computed in shaders from world coords.
         *  - All colours are written as sRGB and output without conversion (flat illustrated look),
         *    so THREE.Color is avoided on purpose (it would linearise the hex values).
         *
         * Public API (createCity): state {introT, boost, px, py, scroll, reduced}, renameNextSign(name),
         *   start(), stop(), resetIntro(), dispose(). app.js tweens state.introT and state.boost.
         */


        const BLOCK = 88, CROSS = 18, NB = 8, L = BLOCK * NB;
        const ROAD = 17, WALK = 22.5, FRONT = 23.5;           // half widths: road, sidewalk edge, building line
        const CRUISE = 6;                                   // units / second (a slow drive)
        const BOOST = 90;                                   // extra speed at state.boost = 1

        const hex = (h: string): [number, number, number] => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
        const v3 = (h: string) => new THREE.Vector3(...hex(h));

        function mulberry(a: number) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

        /* ---------- shared GLSL: sky gradient + fog colour (so buildings melt into the sky) ---------- */
        const SKY_GLSL = /* glsl */`
        uniform vec3 uSunDir; uniform vec3 uCam; uniform float uTime;
        vec3 skyBase(vec3 d){
          float h = d.y;
          vec3 hor = vec3(1.0, 0.85, 0.72);
          vec3 rose = vec3(0.90, 0.70, 0.68);
          vec3 lav = vec3(0.58, 0.56, 0.72);
          vec3 zen = vec3(0.21, 0.24, 0.44);
          vec3 c = mix(hor, rose, smoothstep(0.0, 0.14, h));
          c = mix(c, lav, smoothstep(0.10, 0.34, h));
          c = mix(c, zen, smoothstep(0.30, 0.85, h));
          if (h < 0.0) c = mix(hor, vec3(0.86, 0.66, 0.66), smoothstep(0.0, -0.2, h));
          float s = max(dot(d, uSunDir), 0.0);
          c += vec3(1.0, 0.68, 0.42) * (pow(s, 6.0) * 0.22 + pow(s, 60.0) * 0.4);
          return c;
        }
        float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(hash12(i), hash12(i+vec2(1,0)), f.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), f.x), f.y); }
        float h31(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float vn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
          return mix(mix(mix(h31(i), h31(i+vec3(1,0,0)), f.x), mix(h31(i+vec3(0,1,0)), h31(i+vec3(1,1,0)), f.x), f.y),
                     mix(mix(h31(i+vec3(0,0,1)), h31(i+vec3(1,0,1)), f.x), mix(h31(i+vec3(0,1,1)), h31(i+vec3(1,1,1)), f.x), f.y), f.z); }
        float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
        /* Horizon cumulus live at infinity in direction space (azimuth, elevation), so buildings always
           sit in front of them, and fog can blend far buildings into the exact sky behind, clouds included. */
        float cdens(vec2 p, float seed){
          float d = -1.0;
          for (int i = 0; i < 9; i++){
            float fi = float(i);
            float x = (hash12(vec2(fi, seed)) - 0.5) * 1.35;
            float r = mix(0.2, 0.42, hash12(vec2(fi, seed + 7.0))) * (1.0 - abs(x) * 0.5);
            float y = -0.32 + r * 0.9 + hash12(vec2(fi, seed + 3.0)) * 0.3 * (1.0 - abs(x));
            d = max(d, 1.0 - length((p - vec2(x, y)) * vec2(1.0, 1.08)) / r);
          }
          d += (vnoise(p * 5.0 + seed) - 0.5) * 0.22 + (vnoise(p * 11.0 + seed) - 0.5) * 0.1;
          return d * smoothstep(-0.46, -0.3, p.y);
        }
        const vec4 CL[6] = vec4[6](vec4(-0.50, -0.035, 0.30, 11.0), vec4(0.47, -0.03, 0.27, 23.0), vec4(-0.24, -0.02, 0.17, 37.0),
                                   vec4(0.25, -0.025, 0.19, 51.0), vec4(-0.85, -0.04, 0.36, 67.0), vec4(0.86, -0.04, 0.34, 83.0));
        vec3 addCumulus(vec3 c, vec3 d){
          float az = atan(d.x, -d.z), el = d.y;
          for (int i = 0; i < 6; i++){
            vec4 C = CL[i];
            vec2 p = vec2(az - C.x - uTime * 0.0012, el - C.y) / C.z;
            if (p.x < -1.0 || p.x > 1.0 || p.y < -0.5 || p.y > 1.0) continue;
            float k = cdens(p, C.w);
            if (k <= 0.0) continue;
            float kn = cdens(p + vec2(0.0, -0.045), C.w);       // the sun is low and behind: undersides glow
            float band = floor(clamp(k * 3.4, 0.0, 2.99)) / 2.0;
            vec3 core = vec3(0.70, 0.55, 0.74), mid = vec3(0.96, 0.67, 0.66), rim = vec3(1.0, 0.87, 0.72);
            vec3 cc = mix(rim, mix(mid, core, band), smoothstep(0.0, 0.5, band + 0.2));
            cc = mix(cc, rim, step(kn, k - 0.07) * 0.6);
            c = mix(c, cc, smoothstep(0.0, 0.025, k) * 0.97 * smoothstep(0.0, 0.03, el));   // never below the horizon (it would ghost over far streets)
          }
          return c;
        }
        vec3 skyAt(vec3 d){
          vec3 c = skyBase(d);
          c += vec3(0.55, 0.45, 0.3) * smoothstep(0.99915, 0.99945, dot(d, uSunDir));   // sun disc, added so it never reads darker than its glow
          return c;
        }
        float fogF(vec3 wp){ float d = length(wp - uCam); return 1.0 - exp(-pow(d / 215.0, 1.55)); }
        vec3 fogMix(vec3 c, vec3 wp){
          float f = fogF(wp);
          vec3 d = normalize(wp - uCam);
          vec3 s = skyAt(d);
          if (f > 0.3) s = addCumulus(s, d);
          return mix(c, s, f);
        }
        `;

        function createCity(canvas: HTMLCanvasElement, opts: { reduced?: boolean; branches?: string[]; signFont?: string } = {}) {
          const state = { introT: 1, boost: 0, px: 0, py: 0, scroll: 0, reduced: !!opts.reduced };
          let renderer: Three.WebGLRenderer;
          try {
            // Check the original context attributes before constructing the renderer.
            // Unsupported devices retain the existing CSS sky.
            const context = canvas.getContext('webgl2', {
              alpha: true, depth: true, stencil: false, antialias: true,
              premultipliedAlpha: true, preserveDrawingBuffer: false,
              powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false,
            });
            if (!context) return null;
            renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
          } catch (e) { return null; }
          if (!renderer.getContext()) return null;
          renderer.setClearColor(0xffc79c, 1);

          const scene = new THREE.Scene();
          const camera = new THREE.PerspectiveCamera(58, 1, 0.5, 1100);
          const uniforms = {
            uSunDir: { value: new THREE.Vector3(-0.07, 0.035, -1).normalize() },
            uLight: { value: new THREE.Vector3(-0.38, 0.26, -1).normalize() },
            uCam: { value: new THREE.Vector3() },
            uTime: { value: 0 },
          };
          const U = (extra = {}) => ({ ...uniforms, ...extra });

          /* ---------- sky dome ---------- */
          const sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 32, 16), new THREE.ShaderMaterial({
            uniforms: U(), side: THREE.BackSide, depthWrite: false,
            vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
            fragmentShader: SKY_GLSL + /* glsl */`
              varying vec3 vDir;
              void main(){
                vec3 d = normalize(vDir);
                vec3 c = skyAt(d);
                float s = dot(d, uSunDir);
                if (d.y > 0.0) {
                  // cloud deck at altitude: projecting through it gives parallax as the camera drives
                  vec2 p = (uCam.xz + d.xz / (d.y + 0.035) * 520.0) / 1250.0 + vec2(uTime * 0.0035, 0.0);
                  float n = fbm(p);
                  float n2 = fbm(p + vec2(0.012, -0.03));          // a step toward the sun
                  float cov = smoothstep(0.54, 0.6, n);
                  float lit = smoothstep(-0.004, 0.02, n - n2);
                  float sunSide = pow(max(s, 0.0), 4.0);
                  vec3 shade = mix(vec3(0.56, 0.47, 0.72), vec3(0.83, 0.55, 0.62), sunSide);
                  vec3 litc = mix(vec3(1.0, 0.76, 0.66), vec3(1.0, 0.88, 0.70), sunSide);
                  vec3 cc = mix(shade, litc, lit);
                  c = mix(c, cc, cov * smoothstep(0.03, 0.17, d.y) * 0.92);
                }
                c = addCumulus(c, d);
                gl_FragColor = vec4(c, 1.0);
              }`,
          }));
          sky.renderOrder = -2;
          scene.add(sky);

          /* ---------- ground: asphalt, markings, sidewalks, sun bands at cross streets ---------- */
          const ground = new THREE.Mesh(new THREE.PlaneGeometry(700, 1400, 14, 28), new THREE.ShaderMaterial({
            uniforms: U(),
            vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
            fragmentShader: SKY_GLSL + /* glsl */`
              varying vec3 vW;
              float band(float x, float a, float b){ float w = fwidth(x) * 0.75; return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x)); }
              void main(){
                float x = vW.x, ax = abs(x);
                float bz = mod(-vW.z, ${BLOCK.toFixed(1)});              // 0..CROSS = cross street
                float cross = band(bz, 0.0, ${CROSS.toFixed(1)});
                vec3 asph = vec3(0.27, 0.27, 0.30) * (0.92 + 0.12 * vnoise(vec2(vW.x, mod(vW.z, ${L.toFixed(1)})) * 0.9));
                vec3 c;
                if (ax < ${ROAD.toFixed(1)} || cross > 0.5) {
                  c = asph;
                  float m = 0.0;
                  // double yellow centre line, white lane dashes, crosswalks
                  float notCross = 1.0 - cross;
                  vec3 yel = vec3(0.98, 0.78, 0.38);
                  c = mix(c, yel, (band(x, -0.34, -0.18) + band(x, 0.18, 0.34)) * notCross * 0.9);
                  float dash = band(mod(-vW.z, 9.0), 0.0, 4.2);
                  m += (band(ax, 8.4, 8.6)) * dash * notCross;
                  float cw = band(bz, ${CROSS.toFixed(1)}, ${(CROSS + 3.5).toFixed(1)}) + band(bz, ${(BLOCK - 3.5).toFixed(1)}, ${BLOCK.toFixed(1)});
                  m += cw * band(mod(x + 0.4, 1.6), 0.0, 0.85) * step(ax, ${ROAD.toFixed(1)});
                  c = mix(c, vec3(0.88, 0.87, 0.85), clamp(m, 0.0, 1.0) * 0.8);
                } else if (ax < ${WALK.toFixed(1)}) {
                  c = vec3(0.55, 0.53, 0.51);
                  float seam = band(mod(-vW.z, 3.0), 0.0, 0.07) + band(mod(ax, 2.5), 0.0, 0.06);
                  c *= 1.0 - clamp(seam, 0.0, 1.0) * 0.12;
                  c = mix(c, vec3(0.70, 0.68, 0.65), band(ax, ${ROAD.toFixed(1)}, ${(ROAD + 0.35).toFixed(1)}));   // curb
                } else {
                  c = vec3(0.2, 0.2, 0.22);
                }
                // the low sun streams through each cross street and lays a warm band over the avenue
                float skew = x * 0.32;
                float sb = smoothstep(-2.0, 2.5, bz - 3.0 + skew) * (1.0 - smoothstep(${(CROSS - 4).toFixed(1)}, ${(CROSS + 1).toFixed(1)}, bz - 3.0 + skew));
                c = mix(c * vec3(0.82, 0.84, 0.94), c * vec3(1.28, 1.1, 0.9) + vec3(0.04, 0.02, 0.0), sb);
                // glare: the sun reflected down the middle of the road
                vec3 vd = normalize(vW - uCam);
                float g = pow(max(dot(reflect(vd, vec3(0.0, 1.0, 0.0)), uSunDir), 0.0), 90.0);
                c += vec3(1.0, 0.72, 0.45) * g * 0.55;
                c = fogMix(c, vW);
                gl_FragColor = vec4(c, 1.0);
              }`,
          }));
          ground.rotation.x = -Math.PI / 2;
          scene.add(ground);

          /* ---------- buildings ---------- */
          const rnd = mulberry(4821);
          const R = (a: number, b: number) => a + (b - a) * rnd();
          type Prop = [number, number, number, number, number, number, string, number?];
          const bld: Array<[number, number, number, number, number, number, string, number, number]> = [];      // [cx, y0, cz, sx, sy, sz, albedoIndex, colW, style]
          const tanks = [];    // [x, y, z, r]
          const roofBoxes: Prop[] = []; // AC units, stair bulkheads, antennas: [x,y,z, sx,sy,sz, hex]
          // style: 0 brick, 1 limestone, 2 concrete ribbon, 3 glass curtain wall, 4 plain trim (cornice ledges)
          const ALB = [
            ['#8b5847', '#9a6450', '#7a4e42', '#a06a55', '#86604f'],
            ['#cbbfa9', '#b9ad98', '#d6cdbb', '#bdb3a3'],
            ['#a4a29d', '#8e8c88', '#b3afa7'],
            ['#4f5761', '#5d6570', '#454c55'],
            ['#d2c8b6'],
          ];
          const pickStyle = (tall: boolean) => { const r = rnd(); return tall ? (r < 0.45 ? 3 : r < 0.75 ? 2 : 1) : (r < 0.4 ? 0 : r < 0.72 ? 1 : r < 0.9 ? 2 : 3); };
          const pickAlb = (st: number) => ALB[st][Math.floor(rnd() * ALB[st].length)];
          for (let b = 0; b < NB; b++) {
            const zNear = -(b * BLOCK + CROSS), zFar = -((b + 1) * BLOCK);
            for (const side of [-1, 1]) {
              let z = zNear;
              while (z > zFar + 0.5) {
                let len = R(12, 24); if (z - len < zFar + 9) len = z - zFar;
                const front = FRONT + R(0, 2.5), depth = R(18, 40);
                const tall = rnd();
                const h = tall < 0.5 ? R(13, 28) : tall < 0.86 ? R(28, 50) : R(50, 92);
                const cx = side * (front + depth / 2), cz = z - len / 2, L0 = len - 0.4;
                const st = pickStyle(h > 55), alb = pickAlb(st), colW = R(2.6, 3.8);
                bld.push([cx, 0, cz, depth, h, L0, alb, colW, st]);
                // cornice ledge: a real slab that sticks out at the top of masonry buildings
                if (st < 2 && rnd() < 0.8) bld.push([cx, h - 1.3, cz, depth + 1.2, 0.75, L0 + 0.8, st === 0 ? '#c9bca6' : '#ddd3c2', 3, 4]);
                if (h > 32 && rnd() < 0.6) {               // setback tiers
                  let y = h, w = depth * 0.72, l = L0 * 0.78, x = side * (front + 2.5 + w / 2);
                  const tiers = h > 60 ? 2 : 1;
                  for (let t = 0; t < tiers; t++) {
                    const th = h * R(0.14, 0.3);
                    bld.push([x, y, cz, w, th, l, alb, colW, st]);
                    y += th; w *= 0.7; l *= 0.75; x = side * (front + 5 + w / 2);
                  }
                  if (rnd() < 0.5) roofBoxes.push([x + side * 2, y, cz, 0.18, R(6, 12), 0.18, '#4a4c52']);   // antenna
                } else {
                  if (h < 50 && rnd() < 0.4) tanks.push([cx + side * R(-depth * 0.25, depth * 0.2), h, cz + R(-L0 * 0.25, L0 * 0.25), R(1.3, 1.8)]);
                  const n = 1 + Math.floor(rnd() * 3);
                  for (let k = 0; k < n; k++) {
                    const bulk = rnd() < 0.3;
                    roofBoxes.push([cx + side * R(-depth * 0.3, depth * 0.3), h, cz + R(-L0 * 0.3, L0 * 0.3),
                      bulk ? R(3, 4.5) : R(1.4, 2.4), bulk ? R(2.4, 3) : R(0.9, 1.4), bulk ? R(3, 4) : R(1.2, 2), bulk ? '#9b958c' : '#9a9da1']);
                  }
                }
                z -= len;
              }
              // back row: taller skyline behind the street wall
              for (let k = 0; k < 3; k++) {
                const bz = zNear - R(0, 66), d = R(16, 30);
                const h = R(60, 175), st = pickStyle(true);
                bld.push([side * R(66, 120), 0, bz, d, h, R(16, 28), pickAlb(st), R(3, 4), st]);
              }
            }
          }

          const boxGeo = new THREE.BoxGeometry(1, 1, 1); boxGeo.translate(0, 0.5, 0);
          const COUNT = bld.length * 2;
          const bMat = new THREE.ShaderMaterial({
            uniforms: U(),
            vertexShader: /* glsl */`
              attribute vec4 aInfo;            // albedo rgb (packed below), colW
              attribute vec4 aAlb;
              varying vec3 vW; varying vec3 vN; varying vec4 vFace; varying vec4 vInfo; varying vec3 vAlb; varying float vY0;
              void main(){
                vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
                vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
                vW = w.xyz; vN = normal; vInfo = aInfo; vAlb = aAlb.rgb; vY0 = instanceMatrix[3].y;
                vec3 p = position;
                if (abs(normal.x) > 0.5) vFace = vec4((p.z + 0.5) * sc.z, p.y * sc.y, sc.z, sc.y);
                else if (abs(normal.z) > 0.5) vFace = vec4((p.x + 0.5) * sc.x, p.y * sc.y, sc.x, sc.y);
                else vFace = vec4((p.x + 0.5) * sc.x, (p.z + 0.5) * sc.z, sc.x, sc.z);
                gl_Position = projectionMatrix * viewMatrix * w;
              }`,
            fragmentShader: SKY_GLSL + /* glsl */`
              uniform vec3 uLight;
              varying vec3 vW; varying vec3 vN; varying vec4 vFace; varying vec4 vInfo; varying vec3 vAlb; varying float vY0;
              float box(vec2 f, vec2 a, vec2 b){ vec2 w = fwidth(f) * 0.8; vec2 s = smoothstep(a - w, a + w, f) * (1.0 - smoothstep(b - w, b + w, f)); return s.x * s.y; }
              float hline(float y, float a, float b){ float w = fwidth(y) * 0.8; return smoothstep(a - w, a + w, y) * (1.0 - smoothstep(b - w, b + w, y)); }
              // running-bond brick: x = mortar amount, y = per-brick tone; fades out when bricks get sub-pixel
              vec2 brick(vec2 p){
                float ry = p.y / 0.3; float row = floor(ry);
                float x = p.x / 0.62 + mod(row, 2.0) * 0.5;
                vec2 f = vec2(fract(x), fract(ry)); vec2 w = fwidth(vec2(x, ry));
                float fade = 1.0 - smoothstep(0.12, 0.4, max(w.x, w.y));
                float mx = smoothstep(0.03, 0.03 + w.x * 1.5, min(f.x, 1.0 - f.x));
                float my = smoothstep(0.07, 0.07 + w.y * 1.5, min(f.y, 1.0 - f.y));
                return vec2((1.0 - mx * my) * fade, (hash12(vec2(floor(x), row)) - 0.5) * 0.16 * fade);
              }
              void main(){
                vec3 n = normalize(vN);
                vec3 alb = vAlb;
                float seed = vInfo.x, colW = vInfo.y, style = vInfo.z;
                float u = vFace.x, v = vFace.y, U = vFace.z, V = vFace.w;
                float ndl = dot(n, uLight);
                vec3 sunCol = vec3(1.0, 0.83, 0.64);
                vec3 amb = mix(vec3(0.40, 0.42, 0.50), vec3(0.64, 0.64, 0.70), n.y * 0.5 + 0.5);
                vec2 e2 = min(vFace.xy, vFace.zw - vFace.xy);
                float e = min(e2.x, e2.y);
                float edge = 1.0 - smoothstep(0.0, fwidth(e) * 1.4, e);
                vec3 c;
                if (n.y > 0.5) {
                  // roof: tar/gravel with a lighter coping stone round the parapet
                  vec3 roof = vec3(0.42, 0.41, 0.40) * (0.9 + 0.2 * vnoise(vW.xz * 0.7));
                  roof = mix(roof, vec3(0.70, 0.68, 0.64), 1.0 - smoothstep(0.3, 0.3 + fwidth(e) * 1.5, e));
                  if (style > 3.5) roof = alb;
                  c = roof * (amb * 1.05 + sunCol * max(ndl, 0.0) * 1.3);
                } else {
                  // light: sky fill + low sun on the upper floors (the street wall opposite shades the rest)
                  float shadowY = 18.0 + 28.0 * vnoise(vec2(mod(vW.z, ${L.toFixed(1)}) * 0.025, seed * 9.0));
                  float sunM = smoothstep(shadowY - 2.0, shadowY + 2.0, vW.y) * smoothstep(0.0, 0.08, ndl);
                  vec3 light = amb * 0.95 + sunCol * max(ndl, 0.0) * 1.7 * sunM;
                  light += vec3(0.09, 0.07, 0.05) * (1.0 - smoothstep(0.0, 18.0, vW.y));     // warm street bounce
                  light *= mix(0.72, 1.0, smoothstep(0.0, 14.0, vW.y));                      // street-level occlusion

                  // facade material
                  vec3 wall = alb;
                  if (style < 0.5) { vec2 bk = brick(vec2(u, v)); wall *= 1.0 + bk.y; wall = mix(wall, vec3(0.72, 0.69, 0.64), bk.x * 0.55); }
                  else if (style < 1.5) { wall *= 1.0 - hline(fract(v / 0.9), 0.0, 0.03) * 0.12 * (1.0 - smoothstep(0.02, 0.06, fwidth(v / 0.9))); }
                  wall *= 1.0 - 0.08 * vnoise(vec2(u * 1.4 + seed * 7.0, v * 0.07));      // rain streaks
                  c = wall;

                  bool base = vY0 < 0.1;
                  float gH = base ? 4.8 : 0.0;
                  float nCols = max(1.0, floor(U / colW)); float cw = U / nCols;
                  vec2 g = vec2(u / cw, (v - gH) / 3.5);
                  vec2 cell = floor(g), f = fract(g);
                  float zone = step(gH + 0.3, v) * step(v, V - 1.7) * step(style, 3.5);

                  vec2 a, b2;
                  if (style < 0.5)      { a = vec2(0.29, 0.22); b2 = vec2(0.71, 0.80); }
                  else if (style < 1.5) { a = vec2(0.22, 0.20); b2 = vec2(0.78, 0.82); }
                  else if (style < 2.5) { a = vec2(0.02, 0.38); b2 = vec2(0.98, 0.90); }
                  else                  { a = vec2(0.035, 0.26); b2 = vec2(0.965, 0.97); }

                  // limestone piers between bays, concrete slab lines, curtain-wall spandrels
                  if (style > 0.5 && style < 1.5) { float pier = 1.0 - box(f, vec2(0.09, -1.0), vec2(0.91, 2.0)); c = mix(c, c * 1.07, pier * zone); c *= 1.0 - (hline(f.x, 0.09, 0.105) + hline(f.x, 0.895, 0.91)) * 0.18 * zone; }
                  if (style > 1.5 && style < 2.5) c *= 1.0 - hline(f.y, 0.0, 0.035) * 0.22 * zone;
                  if (style > 2.5 && style < 3.5) { c = mix(vec3(0.24, 0.27, 0.31), alb * 0.9, 0.5); c *= 1.0 - hline(f.y, 0.0, 0.03) * 0.3; }

                  // sills + lintels on masonry
                  if (style < 1.5) {
                    float sill = box(f, vec2(a.x - 0.05, a.y - 0.075), vec2(b2.x + 0.05, a.y - 0.02)) * zone;
                    float sillSh = box(f, vec2(a.x - 0.05, a.y - 0.11), vec2(b2.x + 0.05, a.y - 0.075)) * zone;
                    c = mix(c, vec3(0.80, 0.77, 0.72), sill);
                    c *= 1.0 - sillSh * 0.3;
                    if (style < 0.5) c = mix(c, vec3(0.74, 0.70, 0.64), box(f, vec2(a.x - 0.04, b2.y + 0.02), vec2(b2.x + 0.04, b2.y + 0.09)) * zone);
                  }
                  c *= light;

                  // windows: frame, recessed glass, mullions, blinds, a few lit rooms
                  float frameW = style > 2.5 ? 0.025 : 0.045;
                  float outer = box(f, a - vec2(frameW, frameW * 0.8), b2 + vec2(frameW, frameW * 0.8)) * zone;
                  float win = box(f, a, b2) * zone;
                  vec2 gf = clamp((f - a) / (b2 - a), 0.0, 1.0);
                  float h = hash12(cell + seed * 131.0), h2 = hash12(cell * 1.7 + seed * 17.0);
                  vec3 frameC = style > 2.5 ? vec3(0.20, 0.21, 0.23) : (hash12(vec2(seed, 5.0)) > 0.5 ? vec3(0.84, 0.82, 0.78) : vec3(0.18, 0.18, 0.19));
                  vec3 refl = mix(vec3(0.66, 0.62, 0.70), vec3(0.34, 0.36, 0.44), gf.y);
                  refl = mix(refl, vec3(1.0, 0.84, 0.66), max(ndl, 0.0) * 1.6 * sunM);
                  vec3 interior = h > 0.88 ? vec3(0.96, 0.78, 0.52) * (0.75 + 0.25 * h2) : vec3(0.13, 0.14, 0.17) + 0.05 * h2;
                  vec3 glass = mix(interior, refl, h > 0.88 ? 0.22 : (style > 2.5 ? 0.78 : 0.55));
                  if (h2 > 0.62 && style < 2.5) glass = mix(glass, vec3(0.76, 0.72, 0.64) * (amb + 0.2), step(1.0 - (h2 - 0.62) * 1.6, gf.y));  // blinds
                  glass *= mix(0.62, 1.0, smoothstep(0.0, 0.16, 1.0 - gf.y));                // reveal shadow under the head
                  glass *= mix(0.8, 1.0, smoothstep(0.0, 0.08, gf.x));
                  float mull = 0.0;
                  if (style < 1.5) mull = hline(gf.x, 0.48, 0.52) + hline(gf.y, 0.68, 0.71);
                  else if (style < 2.5) mull = hline(fract(gf.x * 3.0), 0.0, 0.03);
                  else mull = hline(fract(gf.x * 2.0), 0.0, 0.02);
                  glass = mix(glass, frameC * (amb + 0.15), clamp(mull, 0.0, 1.0));
                  c = mix(c, frameC * light, outer - win);
                  c = mix(c, glass, win);

                  // cornice band + shadow line at the top of masonry walls
                  if (style < 1.5 && !(vY0 > 0.1 && V < 1.0)) {
                    c = mix(c, vec3(0.82, 0.78, 0.70) * light, hline(v, V - 1.5, V - 0.7));
                    c *= 1.0 - hline(v, V - 1.75, V - 1.5) * 0.35;
                  }

                  // street level: storefront bays, signage band, a few awnings
                  if (base && v < gH) {
                    float sx = fract(u / cw); float bay = floor(u / cw);
                    float hb = hash12(vec2(bay, seed));
                    vec3 pierC = mix(alb, vec3(0.30, 0.29, 0.29), 0.55) * light;
                    float sg = box(vec2(sx, v), vec2(0.07, hb > 0.75 ? 0.0 : 0.45), vec2(0.93, 3.35));
                    vec3 shop = mix(vec3(0.95, 0.74, 0.50) * (0.55 + 0.4 * hb), refl * 0.8, 0.32);
                    shop *= mix(0.7, 1.0, smoothstep(3.35, 2.6, v));
                    shop = mix(shop, vec3(0.16, 0.16, 0.17), hline(sx, 0.495, 0.505) + hline(v, 2.55, 2.6));
                    c = mix(pierC, shop, sg);
                    float sign = hline(v, 3.55, 4.35);
                    vec3 signC = hash12(vec2(seed, 9.0)) > 0.5 ? vec3(0.13, 0.14, 0.16) : vec3(0.22, 0.20, 0.18);
                    c = mix(c, signC * (light + 0.1), sign);
                    c = mix(c, vec3(0.9, 0.82, 0.64) * 0.6, sign * box(vec2(sx, v), vec2(0.3, 3.85), vec2(0.7, 4.05)));
                    if (hash12(vec2(seed, 3.0)) > 0.55) {
                      float aw = hline(v, 3.0, 3.5) * box(vec2(sx, 0.5), vec2(0.05, 0.0), vec2(0.95, 1.0));
                      vec3 awc = hash12(vec2(seed, 4.0)) > 0.5 ? vec3(0.36, 0.20, 0.19) : vec3(0.19, 0.27, 0.24);
                      awc *= 1.0 - hline(fract(u * 1.2), 0.0, 0.5) * 0.15;
                      c = mix(c, awc * light * 1.2, aw);
                      c *= 1.0 - hline(v, 2.75, 3.0) * box(vec2(sx, 0.5), vec2(0.05, 0.0), vec2(0.95, 1.0)) * 0.35;   // awning shadow
                    }
                  }
                }
                c *= 1.0 - edge * 0.14;
                c = fogMix(c, vW);
                gl_FragColor = vec4(c, 1.0);
              }`,
          });
          const bMesh = new THREE.InstancedMesh(boxGeo, bMat, COUNT);
          const aInfo = new Float32Array(COUNT * 4), aAlb = new Float32Array(COUNT * 4);
          const M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
          bld.forEach((b, i) => {
            for (let k = 0; k < 2; k++) {
              const j = i * 2 + k;
              P.set(b[0], b[1], b[2] - k * L); S.set(b[3], b[4], b[5]);
              M.compose(P, Q, S); bMesh.setMatrixAt(j, M);
              aInfo.set([(i * 0.6180339) % 1 * 10, b[7], b[8], 0], j * 4);
              aAlb.set([...hex(b[6]), 0], j * 4);
            }
          });
          boxGeo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(aInfo, 4));
          boxGeo.setAttribute('aAlb', new THREE.InstancedBufferAttribute(aAlb, 4));
          bMesh.frustumCulled = false;
          scene.add(bMesh);

          /* ---------- props: one faceted toon material, per-instance colour ---------- */
          const propMat = new THREE.ShaderMaterial({
            uniforms: U({ uEmit: { value: 0 } }),
            vertexShader: /* glsl */`
              attribute vec3 aCol; varying vec3 vW; varying vec3 vCol;
              void main(){ vec4 w = modelMatrix * instanceMatrix * vec4(position,1.0); vW = w.xyz; vCol = aCol; gl_Position = projectionMatrix * viewMatrix * w; }`,
            fragmentShader: SKY_GLSL + /* glsl */`
              uniform vec3 uLight; uniform float uEmit; varying vec3 vW; varying vec3 vCol;
              void main(){
                vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
                float l = max(dot(n, uLight), 0.0);
                vec3 amb = mix(vec3(0.40, 0.42, 0.50), vec3(0.64, 0.64, 0.70), n.y * 0.5 + 0.5);
                vec3 c = vCol * (amb + vec3(1.0, 0.83, 0.64) * l * 1.35);
                c *= 0.88 + 0.24 * vnoise(vW.xy * 2.3 + mod(vW.z, ${L.toFixed(1)}) * 1.7);
                c = mix(c, vCol, uEmit);
                c = fogMix(c, vW);
                gl_FragColor = vec4(c, 1.0);
              }`,
          });
          function instanced(geo: Three.BufferGeometry, items: Prop[], emit = 0) {   // items: [x,y,z, sx,sy,sz, hexColor, rotY]
            const mat = propMat.clone(); mat.uniforms = U({ uEmit: { value: emit } });
            const mesh = new THREE.InstancedMesh(geo, mat, items.length * 2);
            const col = new Float32Array(items.length * 6);
            items.forEach((it, i) => {
              for (let k = 0; k < 2; k++) {
                Q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), it[7] || 0);
                M.compose(P.set(it[0], it[1], it[2] - k * L), Q, S.set(it[3], it[4], it[5]));
                mesh.setMatrixAt(i * 2 + k, M);
                col.set(hex(it[6]), (i * 2 + k) * 3);
              }
            });
            geo.setAttribute('aCol', new THREE.InstancedBufferAttribute(col, 3));
            mesh.frustumCulled = false;
            scene.add(mesh);
            return mesh;
          }
          const unitBox = () => { const g = new THREE.BoxGeometry(1, 1, 1); g.translate(0, 0.5, 0); return g; };

          // water tanks on low roofs (legs omitted: the tank sits on a short drum)
          const tankGeo = new THREE.CylinderGeometry(1, 1, 1, 10); tankGeo.translate(0, 0.5, 0);
          const capGeo = new THREE.ConeGeometry(1.08, 1, 10); capGeo.translate(0, 0.5, 0);
          instanced(tankGeo, tanks.map(([x, y, z, r]) => [x, y + 1.2, z, r, r * 1.7, r, '#6f5646']));
          instanced(capGeo, tanks.map(([x, y, z, r]) => [x, y + 1.2 + r * 1.7, z, r, r * 0.8, r, '#4a3d35']));
          instanced(unitBox(), roofBoxes);

          // street trees, lamps, mast arms with traffic lights and branch-name signs
          const clumps: number[][] = [], trunks: Array<[number, number, number, number]> = [], boughs: Array<[number, number, number, number, number, number]> = [], grates: Prop[] = [], posts: Prop[] = [], arms: Prop[] = [], heads: Prop[] = [], glows: number[] = [];
          const masts: Prop[] = [], mastArms: Prop[] = [], lights: Prop[] = [], signPos: number[][] = [];
          for (let b = 0; b < NB; b++) {
            const z0 = -(b * BLOCK + CROSS);
            for (const side of [-1, 1]) {
              for (let z = z0 - 6; z > z0 - (BLOCK - CROSS) + 5; z -= 11) {
                if (rnd() < 0.18) continue;
                // a street tree: tapered trunk, a few boughs, a crown of ~10 lumpy leaf clumps, an iron grate
                const r = R(2.2, 3.1), x = side * R(WALK - 2.4, WALK - 1.4);
                const cy = 3.8 + r * 0.85, seed = rnd() * 100;
                const tc = hex(['#4f6a3e', '#5a7444', '#465f3b', '#66773f', '#52683f'][Math.floor(rnd() * 5)]);
                trunks.push([x, 0, z, cy - 0.6]);
                grates.push([x, 0, z, 1.6, 0.05, 1.6, '#25262a']);
                for (let k = 0; k < 3; k++) {
                  const a = rnd() * Math.PI * 2, y0 = 2.6 + rnd() * 1.2;
                  boughs.push([x, y0, z, x + Math.cos(a) * r * 0.55, cy + R(-0.2, 0.6) * r * 0.5, z + Math.sin(a) * r * 0.55]);
                }
                const n = 13, tall = R(0.75, 1.15), leanX = R(-0.25, 0.25), leanZ = R(-0.25, 0.25);
                for (let k = 0; k < n; k++) {
                  let dx = 0, dy = 0, dz = 0, s = r * 0.72;
                  if (k > 0) {
                    const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, q = Math.sqrt(1 - u * u);
                    dx = q * Math.cos(a); dz = q * Math.sin(a); dy = Math.max(u, -0.45) * 0.8 + 0.08;
                    s = r * R(0.34, 0.56);
                  }
                  const tint = R(0.9, 1.1);
                  clumps.push([x + (dx + leanX * (dy + 0.5)) * r * 0.62, cy + dy * r * 0.62 * tall, z + (dz + leanZ * (dy + 0.5)) * r * 0.62, s * R(0.85, 1.05), x, cy, z, r, seed + k * 7.3, tc[0] * tint, tc[1] * tint, tc[2] * tint * R(0.9, 1.05)]);
                }
              }
              for (let z = z0 - 11.5; z > z0 - (BLOCK - CROSS); z -= 22) {
                const x = side * (ROAD + 0.9);
                posts.push([x, 0, z, 0.22, 7.6, 0.22, '#2d2f35']);
                arms.push([x - side * 0.9, 7.5, z, 1.8, 0.16, 0.16, '#2d2f35']);
                heads.push([x - side * 1.7, 7.25, z, 0.8, 0.28, 0.5, '#ffe6b8']);
                glows.push(x - side * 1.7, 7.0, z, 1);
              }
            }
            // traffic mast on the right near corner + sign over the road
            const mz = z0 - 1.5;
            masts.push([ROAD + 1.2, 0, mz, 0.42, 9.4, 0.42, '#2a2c31']);
            mastArms.push([ROAD - 4.8, 9.0, mz, 12.4, 0.3, 0.3, '#2a2c31']);
            lights.push([ROAD - 9.6, 6.6, mz, 0.9, 2.4, 0.7, '#1f2024']);
            glows.push(ROAD - 9.6, 7.0, mz + 0.4, 2);         // green lamp
            signPos.push([ROAD - 3.6, 7.85, mz + 0.2]);
            // left side: a plain light on a pole
            masts.push([-ROAD - 1.2, 0, mz, 0.42, 5.8, 0.42, '#2a2c31']);
            lights.push([-ROAD - 1.2, 5.8, mz, 0.9, 2.4, 0.7, '#1f2024']);
            glows.push(-ROAD - 1.2, 6.2, mz + 0.4, 2);
          }
          instanced(unitBox(), [...grates, ...posts, ...arms, ...masts, ...mastArms, ...lights]);

          /* ---------- trees ----------
             Bark: tapered cylinders (trunk + boughs aimed into the crown) on the prop material.
             Foliage: icosahedron clumps pushed out by 3D noise into lumps; the fragment shader adds
             leaf-scale light/dark, inner shade, sun through the crown edges, and cuts ragged holes
             near the silhouette so the outline reads as leaves. Noise is keyed on crown-local coords
             + a per-tree seed, so both copies of the period look identical. Crowns sway a little. */
          const barkMat = propMat.clone(); barkMat.uniforms = U({ uEmit: { value: 0 } });
          const trunkGeo = new THREE.CylinderGeometry(0.17, 0.3, 1, 8); trunkGeo.translate(0, 0.5, 0);
          const boughGeo = new THREE.CylinderGeometry(0.05, 0.11, 1, 6); boughGeo.translate(0, 0.5, 0);
          const Y = new THREE.Vector3(0, 1, 0), D = new THREE.Vector3();
          function bark<T>(geo: Three.BufferGeometry, list: T[], build: (item: T, copy: number) => void) {
            const mesh = new THREE.InstancedMesh(geo, barkMat, list.length * 2);
            const col = new Float32Array(list.length * 6);
            list.forEach((it, i) => { for (let k = 0; k < 2; k++) { build(it, k); mesh.setMatrixAt(i * 2 + k, M); col.set(hex('#4b4039'), (i * 2 + k) * 3); } });
            geo.setAttribute('aCol', new THREE.InstancedBufferAttribute(col, 3));
            mesh.frustumCulled = false; scene.add(mesh);
          }
          bark(trunkGeo, trunks, ([x, y, z, h], k) => M.compose(P.set(x, y, z - k * L), Q.identity(), S.set(1, h, 1)));
          bark(boughGeo, boughs, ([x0, y0, z0, x1, y1, z1], k) => {
            D.set(x1 - x0, y1 - y0, z1 - z0); const len = D.length(); D.normalize();
            M.compose(P.set(x0, y0, z0 - k * L), Q.setFromUnitVectors(Y, D), S.set(1, len, 1));
          });

          const leafGeo = new THREE.IcosahedronGeometry(1, 2);
          const leafMat = new THREE.ShaderMaterial({
            uniforms: U(),
            vertexShader: SKY_GLSL + /* glsl */`
              attribute vec3 aCol; attribute vec4 aCrown; attribute float aSeed;
              varying vec3 vW; varying vec3 vN; varying vec3 vCol; varying vec4 vCrown; varying vec3 vLp;
              void main(){
                mat4 m = modelMatrix * instanceMatrix;
                vec4 w = m * vec4(position, 1.0);
                vec3 nrm = normalize(mat3(m) * normal);
                float s = length(instanceMatrix[0].xyz);
                vec3 lp = w.xyz - aCrown.xyz + aSeed * vec3(17.0, 31.0, 7.0);
                float lump = vn3(lp * 0.85) * 0.6 + vn3(lp * 2.2) * 0.3;
                w.xyz += nrm * (lump - 0.42) * s * 0.75;
                // a slow sway, stronger toward the top of the crown
                float up = clamp((w.y - aCrown.y + aCrown.w) / (2.0 * aCrown.w), 0.0, 1.0);
                w.x += sin(uTime * 1.1 + aSeed) * 0.07 * up;
                w.z += cos(uTime * 0.9 + aSeed * 1.7) * 0.05 * up;
                vW = w.xyz; vN = nrm; vCol = aCol; vCrown = aCrown; vLp = lp;
                gl_Position = projectionMatrix * viewMatrix * w;
              }`,
            fragmentShader: SKY_GLSL + /* glsl */`
              uniform vec3 uLight;
              varying vec3 vW; varying vec3 vN; varying vec3 vCol; varying vec4 vCrown; varying vec3 vLp;
              void main(){
                vec3 fn = normalize(cross(dFdx(vW), dFdy(vW)));
                vec3 n = normalize(mix(normalize(vN), fn, 0.35));
                float l1 = vn3(vLp * 3.0), l2 = vn3(vLp * 7.5 + 3.1), l3 = vn3(vLp * 16.0 + 9.7);
                float leaf = l1 * 0.5 + l2 * 0.32 + l3 * 0.18;
                vec3 V = normalize(uCam - vW);
                float fres = 1.0 - abs(dot(n, V));
                if (fres > 0.42 && leaf < (fres - 0.42) * 1.7 + 0.24) discard;     // ragged leafy outline
                float depth = clamp(length(vW - vCrown.xyz) / vCrown.w, 0.0, 1.3);
                float ao = mix(0.32, 1.0, smoothstep(0.25, 1.0, depth));
                ao *= mix(0.55, 1.0, smoothstep(-0.7, 0.5, (vW.y - vCrown.y) / vCrown.w));
                float ndl = dot(n, uLight);
                float wrap = clamp((ndl + 0.3) / 1.3, 0.0, 1.0);
                vec3 base = vCol * (0.82 + 0.36 * leaf);
                vec3 c = base * (vec3(0.36, 0.40, 0.47) * ao + vec3(1.0, 0.84, 0.6) * wrap * 1.3 * ao);
                c *= mix(0.55, 1.16, smoothstep(0.3, 0.72, leaf));                    // leaf clusters vs gaps
                c = mix(c, c * vec3(1.12, 1.1, 0.78), smoothstep(0.62, 0.8, leaf) * wrap);  // sunlit yellow-green tips
                float back = pow(clamp(dot(-V, uLight), 0.0, 1.0), 3.0) * smoothstep(0.2, 0.9, fres);
                c += vCol * vec3(1.15, 1.0, 0.45) * back * 0.55;                       // sun through the edges
                c = fogMix(c, vW);
                gl_FragColor = vec4(c, 1.0);
              }`,
          });
          {
            const N = clumps.length * 2;
            const mesh = new THREE.InstancedMesh(leafGeo, leafMat, N);
            const col = new Float32Array(N * 3), crown = new Float32Array(N * 4), sd = new Float32Array(N);
            clumps.forEach((c, i) => {
              for (let k = 0; k < 2; k++) {
                const j = i * 2 + k;
                M.compose(P.set(c[0], c[1], c[2] - k * L), Q.identity(), S.set(c[3], c[3] * 0.92, c[3]));
                mesh.setMatrixAt(j, M);
                col.set([c[9], c[10], c[11]], j * 3);
                crown.set([c[4], c[5], c[6] - k * L, c[7]], j * 4);
                sd[j] = c[8];
              }
            });
            leafGeo.setAttribute('aCol', new THREE.InstancedBufferAttribute(col, 3));
            leafGeo.setAttribute('aCrown', new THREE.InstancedBufferAttribute(crown, 4));
            leafGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sd, 1));
            mesh.frustumCulled = false; scene.add(mesh);
          }
          instanced(unitBox(), heads, 1);

          // glows: additive soft sprites for lamp heads (amber) and traffic lights (green = checks pass)
          const gArr = [];
          for (let k = 0; k < 2; k++) for (let i = 0; i < glows.length; i += 4) gArr.push(glows[i], glows[i + 1], glows[i + 2] - k * L, glows[i + 3]);
          const gGeo = new THREE.BufferGeometry();
          const gp = new Float32Array(gArr.length / 4 * 3), gk = new Float32Array(gArr.length / 4);
          for (let i = 0; i < gArr.length / 4; i++) { gp.set(gArr.slice(i * 4, i * 4 + 3), i * 3); gk[i] = gArr[i * 4 + 3]; }
          gGeo.setAttribute('position', new THREE.BufferAttribute(gp, 3));
          gGeo.setAttribute('aKind', new THREE.BufferAttribute(gk, 1));
          const glowMat = new THREE.ShaderMaterial({
            uniforms: U({ uPR: { value: 1 }, uH: { value: 900 } }), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
            vertexShader: SKY_GLSL + /* glsl */`
              uniform float uPR; uniform float uH; attribute float aKind; varying float vK; varying float vF;
              void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vK = aKind; vF = fogF(position);
                gl_PointSize = (aKind > 1.5 ? 2.6 : 4.2) * uH * 0.9 / -mv.z * uPR; gl_Position = projectionMatrix * mv; }`,
            fragmentShader: /* glsl */`
              varying float vK; varying float vF;
              void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = pow(max(1.0 - d, 0.0), 2.2);
                vec3 c = vK > 1.5 ? vec3(0.35, 1.0, 0.62) : vec3(1.0, 0.78, 0.45);
                a += smoothstep(0.22, 0.1, d) * 0.8;
                gl_FragColor = vec4(c * a * (1.0 - vF) * 0.85, 1.0); }`,
          });
          const glowPts = new THREE.Points(gGeo, glowMat); glowPts.frustumCulled = false; scene.add(glowPts);

          /* ---------- street signs: branch names on green street-sign plates ---------- */
          const BRANCHES = opts.branches || ['jaipur-flagship', 'c-scheme-studio', 'vaishali-lounge', 'malviya-nagar', 'jhotwara', 'nexora-salonos', 'rajasthan', 'jaipur-salon'];
          const signFont = opts.signFont || '600 54px "JetBrains Mono", monospace';
          function drawSign(cv: HTMLCanvasElement, name: string) {
            const g = cv.getContext('2d'), W = cv.width, H = cv.height;
            if (!g) return;
            g.clearRect(0, 0, W, H);
            g.fillStyle = '#1f6a49'; roundRect(g, 4, 4, W - 8, H - 8, 18); g.fill();
            g.strokeStyle = '#f2f5ef'; g.lineWidth = 7; roundRect(g, 14, 14, W - 28, H - 28, 12); g.stroke();
            g.fillStyle = '#f6f8f2'; g.textBaseline = 'middle'; g.textAlign = 'center';
            let size = 58; g.font = signFont.replace(/\d+px/, size + 'px');
            while (g.measureText(name).width > W - 80 && size > 24) { size -= 2; g.font = signFont.replace(/\d+px/, size + 'px'); }
            g.fillText(name, W / 2, H / 2 + 3);
          }
          function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
          const signMat = (tex: Three.Texture) => new THREE.ShaderMaterial({
            uniforms: U({ uTex: { value: tex } }), transparent: true,
            vertexShader: `varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
            fragmentShader: SKY_GLSL + `uniform sampler2D uTex; varying vec2 vUv; varying vec3 vW;
              void main(){ vec4 t = texture2D(uTex, vUv); if (t.a < 0.05) discard; vec3 c = t.rgb * vec3(0.88, 0.9, 0.92);
                c = fogMix(c, vW); gl_FragColor = vec4(c, t.a); }`,
          });
          const signs: Array<{cv: HTMLCanvasElement; tex: Three.CanvasTexture; meshes: Three.Mesh[]; z: number; name?: string}> = [];   // {cv, tex, meshes:[a,b], z}
          const signGeo = new THREE.PlaneGeometry(6.4, 1.3);
          signPos.forEach((p, i) => {
            const cv = document.createElement('canvas'); cv.width = 640; cv.height = 130;
            drawSign(cv, BRANCHES[i % BRANCHES.length]);
            const tex = new THREE.CanvasTexture(cv); tex.anisotropy = 4;
            const mat = signMat(tex);
            const meshes = [0, 1].map((k) => { const m = new THREE.Mesh(signGeo, mat); m.position.set(p[0], p[1], p[2] - k * L); scene.add(m); return m; });
            signs.push({ cv, tex, meshes, z: p[2] });
          });
          // fonts may land after first draw: redraw once they are ready
          if (document.fonts) document.fonts.ready.then(() => signs.forEach((s, i) => { drawSign(s.cv, s.name || BRANCHES[i % BRANCHES.length]); s.tex.needsUpdate = true; }));

          /* ---------- drive loop ---------- */
          let camZ = -40, last = performance.now(), raf = 0, running = false, w = 1, h = 1;
          let spx = 0, spy = 0, fps: number[] = [], pr = Math.min(window.devicePixelRatio || 1, 1.6);
          const tgt = new THREE.Vector3();

          function resize() {
            w = canvas.clientWidth || 1; h = canvas.clientHeight || 1;
            renderer.setPixelRatio(pr);
            renderer.setSize(w, h, false);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            glowMat.uniforms.uPR.value = pr; glowMat.uniforms.uH.value = h;
          }
          const ro = new ResizeObserver(resize); ro.observe(canvas);
          resize();

          const easeIO = (t: number) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
          function frame(now: number) {
            raf = requestAnimationFrame(frame);
            const dt = Math.min((now - last) / 1000, 0.05); last = now;
            const k = easeIO(Math.min(Math.max(state.introT, 0), 1));
            const reduced = state.reduced;
            const speed = reduced ? 1.6 : CRUISE + (1 - k) * 22 + state.boost * BOOST + state.scroll * 8;
            camZ -= speed * dt;
            if (camZ < -L) camZ += L;
            spx += (state.px - spx) * Math.min(dt * 2.5, 1);
            spy += (state.py - spy) * Math.min(dt * 2.5, 1);
            const t = now / 1000;
            const portrait = w / h < 0.8;
            const camY = 4.4 + (1 - k) * 150 + state.scroll * 3 + (reduced ? 0 : Math.sin(t * 1.3) * 0.05);
            camera.position.set(spx * 1.8 + (1 - k) * -10, camY, camZ);
            tgt.set(spx * 7, (portrait ? 13 : 9.6) - (1 - k) * 60 - spy * 3.5 + state.scroll * 6, camZ - 100);
            camera.lookAt(tgt);
            camera.rotation.z += (reduced ? 0 : Math.sin(t * 0.7) * 0.004) - spx * 0.012;
            const fov = (portrait ? 72 : 50) + state.boost * 6 + (1 - k) * 8;
            if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
            uniforms.uCam.value.copy(camera.position);
            uniforms.uTime.value = t;
            sky.position.copy(camera.position);
            ground.position.z = camZ - 500;   // the ground patch rides along (its pattern uses world coords)
            renderer.render(scene, camera);

            // adaptive resolution: drop the pixel ratio if frames run slow
            fps.push(dt);
            if (fps.length >= 90) {
              const avg = fps.reduce((a, b) => a + b, 0) / fps.length; fps = [];
              if (avg > 0.024 && pr > 0.75) { pr = Math.max(0.75, pr - 0.25); resize(); }
            }
          }

          function start() { if (running) return; running = true; last = performance.now(); raf = requestAnimationFrame(frame); }
          function stop() { running = false; cancelAnimationFrame(raf); }

          /* Repaint the nearest sign at least minAhead units ahead; returns its distance. */
          function renameNextSign(name: string, minAhead = 70) {
            let best = null, bestD = 1e9;
            for (const s of signs) for (const m of s.meshes) {
              const d = camZ - m.position.z;            // positive = ahead
              if (d > minAhead && d < bestD) { bestD = d; best = s; }
            }
            if (!best) return 0;
            best.name = name; drawSign(best.cv, name); best.tex.needsUpdate = true;
            return bestD;
          }

          function dispose() {
            stop(); ro.disconnect();
            scene.traverse((o) => {
              if (o instanceof THREE.Mesh || o instanceof THREE.Points) {
                o.geometry.dispose();
                const materials = Array.isArray(o.material) ? o.material : [o.material];
                materials.forEach(material => material.dispose());
              }
            });
            signs.forEach((s) => s.tex.dispose());
            renderer.dispose();
          }

          return { state, start, stop, renameNextSign, dispose, renderer };
        }

        return { createCity };
        })(THREE) : null;
        /* Laneway — app.js
         * Timeline (seconds from load), from the beat list:
         *   0.00  no loader: camera swoops from aerial down to street level (city.state.introT 0→1
         *         over 3.4s; city.js eases it and adds speed while it lands)
         *   0.50  copy rises: title words, sub, command box, tour card
         *   ~2.2  placeholder commands start typing; tabs auto-advance every 6s
         * Ship (Enter / button): the next street sign 70+ units ahead is repainted with the branch
         *   from the command, the camera surges (state.boost, scaled to that distance) and eases off as it
         *   arrives, and
         *   the Previews tab replays its deploy log for that branch.
         * Logo click replays the intro.
         */
        const createCity = __m_city?.createCity;

        const root = $('#laneway');
        const stage = $('#stage');
        const canvas = $<HTMLCanvasElement>('#city');
        let city: ReturnType<NonNullable<typeof createCity>> = null;
        if (createCity) {
          try { city = createCity(canvas, { reduced }); } catch (e) { console.warn('city failed', e); }
        }
        if (!city) canvas.style.display = 'none';
        else cleanups.push(() => city.dispose());
        const S = city ? city.state : { introT: 1, boost: 0, px: 0, py: 0, scroll: 0 };

        /* run the scene only while the stage is on screen and the tab is visible */
        let onScreen = true;
        function sync() { if (!city) return; (onScreen && !document.hidden) ? city.start() : city.stop(); }
        const visibilityObserver = new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; sync(); });
        visibilityObserver.observe(stage);
        cleanups.push(() => visibilityObserver.disconnect());
        document.addEventListener('visibilitychange', sync);
        sync();

        /* ---------- title words ---------- */
        $$('#title > span').forEach((el) => {
          el.innerHTML = (el.textContent ?? '').trim().split(/\s+/).map((w) => `<span class="w"><span class="wi">${w}</span></span>`).join(' ');
        });

        /* ---------- intro ---------- */
        let introTl: gsap.core.Timeline | null = null;
        function intro() {
          introTl && introTl.kill();
          gsap.killTweensOf(S, 'boost');
          S.boost = 0;
          gsap.killTweensOf(S);
          const ins = $$('[data-in]'), words = $$('.title .wi');
          document.body.classList.remove('is-loading');
          stopTyping();

          if (reduced) {
            S.introT = 1;
            gsap.set([...ins, ...words], { opacity: 1, y: 0, yPercent: 0 });
            afterIntro();
            return;
          }

          gsap.set(ins, { opacity: 0, y: 24 });
          gsap.set($('#tour'), { y: 70 });
          gsap.set(words, { opacity: 0, yPercent: 70 });
          S.introT = 0;

          introTl = gsap.timeline()
            .to(S, { introT: 1, duration: 3.4, ease: 'none' }, 0)
            .to(words, { opacity: 1, yPercent: 0, duration: 1.0, ease: 'power4.out', stagger: 0.06 }, 0.5)
            .to($$('.sub'), { opacity: 1, y: 0, duration: 0.8, ease: 'power3.out' }, 0.9)
            .to($$('.cmd'), { opacity: 1, y: 0, duration: 0.9, ease: 'power3.out' }, 1.05)
            .to($('#tour'), { opacity: 1, y: 0, duration: 1.1, ease: 'power3.out' }, 1.4)
            .add(afterIntro, 2.2);
        }
        function afterIntro() { startTyping(); startTabs(); }

        $('#logo').addEventListener('click', (e) => {
          e.preventDefault();
          const top = root.getBoundingClientRect().top;     // embedded: only scroll back if we're past the hero top
          if (top < 0) window.scrollBy({ top, behavior: 'instant' });
          intro();
        });

        /* ---------- pointer + scroll feed the camera ---------- */
        stage.addEventListener('pointermove', (e) => {
          if (e.pointerType !== 'mouse') return;
          const r = stage.getBoundingClientRect();
          S.px = ((e.clientX - r.left) / r.width - 0.5) * 2;
          S.py = Math.min(Math.max((e.clientY - r.top) / window.innerHeight - 0.5, -0.5), 0.5) * 2;
        });
        stage.addEventListener('pointerleave', () => { S.px = 0; S.py = 0; });
        const nav = $('#nav');
        function onScroll() {
          const vh = window.innerHeight, y = -root.getBoundingClientRect().top;   // scroll measured from the hero's own top
          S.scroll = Math.min(Math.max(y / (vh * 0.6), 0), 1);
          nav.classList.toggle('is-solid', y > 60);
        }
        window.addEventListener('scroll', onScroll, { passive: true });
        onScroll();

        /* ---------- static dashboard bits: log histogram bars + cron run history ---------- */
        (() => {
          const hist = $('#hist'); let x = 7;
          const rnd = () => { x = (x * 9301 + 49297) % 233280; return x / 233280; };
          for (let i = 0; i < 48; i++) {
            const b = document.createElement('i');
            const spike = i === 31 || i === 32 ? 'e' : (i === 18 || i === 40 ? 'w' : '');
            b.style.height = (spike ? 70 + rnd() * 25 : 18 + rnd() * 38) + '%';
            if (spike) b.className = spike;
            hist.appendChild(b);
          }
          $$('.runs').forEach((r) => { r.innerHTML = [...(r.dataset.runs ?? '')].map((c) => `<i class="${c === '1' ? 'ok' : 'bad'}"></i>`).join(''); });
        })();

        /* ---------- nav rail chip + deep-link state ---------- */
        const rail = $('#rail'), chip = $('#railChip');
        // Convert the NodeList to an array because the handlers below use forEach.
        const railLinks = Array.from(rail.querySelectorAll('a')) as HTMLAnchorElement[];
        const updateRailCurrent = () => {
          railLinks.forEach((a) => {
            const target = new URL(a.href, location.href);
            const current = target.pathname === location.pathname && target.hash === location.hash && Boolean(target.hash);
            if (current) a.setAttribute('aria-current', 'location');
            else a.removeAttribute('aria-current');
          });
        };
        railLinks.forEach((a) => {
          a.addEventListener('mouseenter', () => {
            railLinks.forEach((x) => x.classList.toggle('is-hot', x === a));
            chip.style.left = a.offsetLeft + 'px'; chip.style.width = a.offsetWidth + 'px'; chip.style.opacity = '1';
          });
        });
        rail.addEventListener('mouseleave', () => { chip.style.opacity = '0'; railLinks.forEach((x) => x.classList.remove('is-hot')); });
        window.addEventListener('hashchange', updateRailCurrent);
        window.addEventListener('popstate', updateRailCurrent);
        updateRailCurrent();
        cleanups.push(() => {
          window.removeEventListener('hashchange', updateRailCurrent);
          window.removeEventListener('popstate', updateRailCurrent);
        });

        /* ---------- command box ---------- */
        const cmd = $('#cmd'), input = $<HTMLTextAreaElement>('#cmdInput'), ph = $('#ph');
        const PH = [
          'nexora-salonos demo jaipur/flagship',
          'Preview Nexora SalonOS storefront themes',
          'nexora-salonos demo jaipur/c-scheme-studio',
          'Explore Jaipur salon booking reminders',
        ];
        let typeTimer: ReturnType<typeof setTimeout> | number = 0;
        let phIndex = 0, phText = PH[0];
        function stopTyping() { clearTimeout(typeTimer); }
        function startTyping() {
          stopTyping();
          if (reduced) { ph.textContent = PH[0]; phText = PH[0]; return; }
          let i = 0, dir = 1, txt = PH[phIndex % PH.length];
          const tick = () => {
            if (dir > 0) {
              i++; ph.textContent = txt.slice(0, i); phText = txt;
              if (i >= txt.length) { dir = -1; typeTimer = setTimeout(tick, 1900); return; }
              typeTimer = setTimeout(tick, 34 + Math.random() * 30);
            } else {
              i--; ph.textContent = txt.slice(0, i);
              if (i <= 0) { phIndex++; txt = PH[phIndex % PH.length]; dir = 1; typeTimer = setTimeout(tick, 380); return; }
              typeTimer = setTimeout(tick, 14);
            }
          };
          tick();
        }
        input.addEventListener('input', () => cmd.classList.toggle('has-text', input.value.length > 0));
        input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ship(); } });
        cmd.addEventListener('submit', (e) => { e.preventDefault(); ship(); });

        const repos = ['nexora-salonos/jaipur-flagship', 'nexora-salonos/c-scheme-studio', 'nexora-salonos/vaishali-lounge'];
        let repoI = 0;
        $('#repo').addEventListener('click', () => { repoI = (repoI + 1) % repos.length; $('#repoName').textContent = repos[repoI]; });

        /* turn whatever was typed into a branch name for the street sign */
        function toBranch(text: string) {
          const m = text.match(/([a-z0-9._-]+\/[a-z0-9._\/-]+)/i);
          if (m) return m[1].toLowerCase().slice(0, 30);
          if (/^laneway\s/i.test(text) || /\bmain\b/i.test(text)) return 'main';
          const stop = new Set(['a', 'an', 'the', 'for', 'with', 'to', 'of', 'and', 'my', 'up', 'spin', 'ship', 'make', 'add', 'create', 'please', 'new', 'in', 'on']);
          const words = text.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter((w) => w && !stop.has(w)).slice(0, 3);
          return ('feat/' + (words.join('-') || 'new-idea')).slice(0, 30);
        }

        let shipping = false;
        function ship() {
          if (shipping) return;
          shipping = true;
          const text = input.value.trim() || phText;
          const branch = toBranch(text);
          cmd.classList.add('is-shipping');
          const go = $('#go'); const goHTML = go.innerHTML;
          const goLabel = go.querySelector('span');
          if (goLabel) goLabel.textContent = 'Running demo…';
          // repaint the next sign that is still off in the haze, then surge just enough to arrive
          // ~25 units short of it as the boost fades. The profile (0.5s up, 3s down) integrates to
          // ~1.17s of full boost = ~105 units per 1.0 of peak (BOOST 90 in city.js); cruise adds ~21.
          const d = city ? city.renameNextSign(branch, 70) : 0;
          if (!reduced) {
            const peak = Math.min(Math.max((d - 25 - 21) / 105, 0.08), 1);
            gsap.killTweensOf(S, 'boost');
            gsap.timeline()
              .to(S, { boost: peak, duration: 0.5, ease: 'power2.in' })
              .to(S, { boost: 0, duration: 3.0, ease: 'power2.out' });
          }
          selectTab(0, true);
          playLog(branch, text);
          setTimeout(() => { go.innerHTML = goHTML; cmd.classList.remove('is-shipping'); shipping = false; }, 3400);
        }

        /* ---------- Previews deploy log ---------- */
        const LOG: Array<(branch: string) => [string, string, number]> = [
          (b) => [`Opened demo for ${repos[repoI]} @ <span class="lb">${b}</span>`, '0.6s', 350],
          () => ['Loaded salon theme', '3.1s', 520],
          () => ['Loaded services and staff', '18.4s', 820],
          () => ['Prepared sample booking slots', '0.8s', 420],
        ];
        let logTimers: ReturnType<typeof setTimeout>[] = [];
        function playLog(branch: string, text: string) {
          logTimers.forEach(clearTimeout); logTimers = [];
          $('#prBranch').textContent = branch;
          const title = /^laneway\s/i.test(text) ? branch.replace(/^(\w+)\//, '$1: ').replace(/-/g, ' ') : text.slice(0, 48);
          $('#prTitle').textContent = title;
          $('#prUrl').textContent = 'nexorasalon.online · demo';
          const log = $('#log');
          log.innerHTML = '';
          let t = 0;
          LOG.forEach((fn, i) => {
            const [html, time, dur] = fn(branch);
            logTimers.push(setTimeout(() => {
              const li = document.createElement('li'); li.className = 'is-run';
              li.innerHTML = `<b>›</b> ${html}<em>…</em>`;
              log.appendChild(li);
              logTimers.push(setTimeout(() => { li.className = ''; const icon = li.querySelector('b'), elapsed = li.querySelector('em'); if (icon) icon.textContent = '✓'; if (elapsed) elapsed.textContent = time; }, dur));
            }, t));
            t += dur + 60;
          });
          logTimers.push(setTimeout(() => {
            const li = document.createElement('li'); li.className = 'ok'; li.innerHTML = '<b>●</b> Storefront demo ready';
            log.appendChild(li);
          }, t));
        }

        // rollbacks: clicking a row makes it the live deploy (event delegation, rows get rebuilt)
        $('.demo-rb').addEventListener('click', (e) => {
          if (!(e.target instanceof Element)) return;
          const b = e.target.closest('button'); if (!b) return;
          const row = b.closest<HTMLElement>('.rb'), list = row?.parentElement;
          if (!row || !list) return;
          const live = $('.rb.now', list);
          live.classList.remove('now'); const marker = live.querySelector('em');
          if (marker) marker.outerHTML = '<button type="button">View demo</button>';
          row.classList.add('now'); b.outerHTML = '<em>selected</em>';
          list.prepend(row);
        });

        intro();
      }
  ]
  modules.forEach((m) => m().catch((e) => console.error('[DeployPlatformHeaderLaneway] ' + ((e && e.stack) || e))))

  return () => {
    alive = false
    timers.forEach((id) => { G.clearTimeout(id); G.clearInterval(id) })
    cleanups.forEach((f) => f())
  }
}
