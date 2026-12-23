import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {act, create} from 'react-test-renderer';
import PeekRating, {REVIEW_RATING_LABELS} from '../src/components/PeekRating';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const sharedEntry = readFileSync('src/main.tsx', 'utf8');
assert.ok(sharedEntry.includes("import './components/PeekRating.css';"), 'PeekRating CSS is loaded by the shared client entry');
assert.ok(sharedEntry.includes("import './components/RubberSegment.css';"), 'RubberSegment CSS is loaded by the shared client entry');
const peekCss = readFileSync('src/components/PeekRating.css', 'utf8');
const rubberCss = readFileSync('src/components/RubberSegment.css', 'utf8');
assert.match(peekCss, /^\\.peek-rating\\s*\\{/m);
assert.match(rubberCss, /^\\.nx-rubber-segment\\s*\\{/m);
assert.doesNotMatch(peekCss, /(^|})\\s*(?:button|svg|body|html|:root|\\*)\\s*\\{/m, 'PeekRating styles must remain scoped');
assert.doesNotMatch(rubberCss, /(^|})\\s*(?:button|svg|body|html|:root|\\*)\\s*\\{/m, 'RubberSegment styles must remain scoped');

const html = renderToStaticMarkup(<PeekRating value={3} readOnly ariaLabel="Salon rating"/>);
assert.match(html, /role="img"/);
assert.match(html, /Salon rating: 3 of 5/);
assert.equal((html.match(/data-lit="true"/g) || []).length, 3);
assert.doesNotMatch(html, /<button/);

(globalThis as any).window = {addEventListener() {}, removeEventListener() {}};
(globalThis as any).document = {addEventListener() {}, removeEventListener() {}};
(globalThis as any).getComputedStyle = () => ({direction: 'ltr'});

const commits: number[] = [];
const previews: Array<number | null> = [];
let tree: ReturnType<typeof create>;
await act(async () => {
  tree = create(<PeekRating defaultValue={3} labels={REVIEW_RATING_LABELS}
    onChange={n => commits.push(n)} onPreview={n => previews.push(n)}/>);
});
const radios = () => tree.root.findAllByProps({role: 'radio'});
const selected = () => radios().findIndex(radio => radio.props['aria-checked']) + 1;
const row = () => tree.root.findByProps({className: 'peek-rating__row'});
const glyphs = () => tree.root.findAllByProps({className: 'peek-rating__glyph'});
assert.equal(selected(), 3);
assert.equal(radios().length, 5);
assert.equal(radios().filter(r => r.props.tabIndex === 0).length, 1);
assert.equal(radios()[2].props.tabIndex, 0);
assert.ok(radios().every(r => r.props.type === 'button'));
assert.equal(radios()[4].props['aria-label'], '5 of 5, Superb');

await act(async () => {radios()[1].props.onClick({detail: 0});});
assert.equal(selected(), 2);
await act(async () => {radios()[1].props.onClick({detail: 0});});
assert.equal(selected(), 0);
assert.deepEqual(commits, [2, 0]);

let prevented = false;
await act(async () => {radios()[0].props.onKeyDown({key: 'End', preventDefault: () => {prevented = true;}});});
assert.ok(prevented);
assert.equal(selected(), 5);
await act(async () => {radios()[4].props.onKeyDown({key: 'ArrowDown', preventDefault() {}});});
assert.equal(selected(), 4);
(globalThis as any).getComputedStyle = () => ({direction: 'rtl'});
await act(async () => {radios()[3].props.onKeyDown({key: 'ArrowRight', preventDefault() {}});});
assert.equal(selected(), 3);
(globalThis as any).getComputedStyle = () => ({direction: 'ltr'});

const pointer = (x: number, pointerId = 7, pointerType = 'touch') => ({
  button: 0, pointerId, pointerType, clientX: x, clientY: 35,
  currentTarget: {
    getBoundingClientRect: () => ({left: 0, right: 220, top: 0, bottom: 80, width: 220}),
    setPointerCapture() {},
  },
});
const countBefore = commits.length;
await act(async () => {row().props.onPointerMove(pointer(200, 7, 'mouse'));});
assert.equal(selected(), 3, 'Preview must not commit a rating');
assert.equal(glyphs().filter(node => node.props['data-lit']).length, 5);
assert.equal(tree.root.findByProps({className: 'peek-rating__tip'}).props.children, 'Superb');
assert.deepEqual(previews.slice(-1), [5]);
await act(async () => {row().props.onPointerLeave();});
assert.deepEqual(previews.slice(-1), [null]);

await act(async () => {row().props.onPointerDown(pointer(20));});
await act(async () => {row().props.onPointerMove(pointer(200));});
assert.equal(commits.length, countBefore, 'Drag is preview only until release');
await act(async () => {row().props.onPointerUp(pointer(200));});
assert.equal(selected(), 5);
assert.equal(commits.length, countBefore + 1);
assert.equal(commits.at(-1), 5);

await act(async () => {row().props.onPointerDown(pointer(20));});
await act(async () => {row().props.onPointerCancel(pointer(20));});
assert.equal(selected(), 5, 'Cancelled touch leaves the saved selection unchanged');
assert.deepEqual(previews.slice(-1), [null]);
await act(async () => {row().props.onPointerDown(pointer(20));});
await act(async () => {row().props.onPointerUp(pointer(250));});
assert.equal(commits.length, countBefore + 1, 'Release outside control must not commit');

await act(async () => {tree.update(<PeekRating value={4} allowClear={false} onChange={n => commits.push(n)}/>);});
await act(async () => {radios()[3].props.onClick({detail: 0});});
assert.equal(commits.at(-1), 4, 'Required review rating cannot clear to zero');
await act(async () => {radios()[0].props.onClick({detail: 0});});
assert.equal(commits.at(-1), 1);
assert.equal(selected(), 4, 'Controlled value stays in sync with parent prop');

await act(async () => {tree.update(<PeekRating value={4} disabled onChange={n => commits.push(n)}/>);});
const beforeDisabled = commits.length;
assert.ok(radios().every(r => r.props.disabled && r.props.tabIndex === -1));
await act(async () => {radios()[0].props.onClick({detail: 0});});
assert.equal(commits.length, beforeDisabled);

await act(async () => {tree.unmount();});
console.log('PASS: PeekRating SSR, accessible controls, keyboard, controlled state, preview, pointer drag/cancel, clear and disabled behavior.');
