import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { act, create } from 'react-test-renderer';
import { renderToStaticMarkup } from 'react-dom/server';
import { LinkReveal } from '../src/components/LinkReveal';
import { copyShareValue } from '../src/lib/linkClipboard';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const link = 'https://salon.test/customer-app?auth=signup&customer_ref=REALREF';
const setClipboard = (writeText?: (value: string) => Promise<void>) =>
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: writeText ? { writeText } : undefined } });

test('link reveal is masked on the server, copies the complete URL, re-hides and resets on identity changes', async () => {
  const markup = renderToStaticMarkup(<LinkReveal value={link} label="Referral link" hideAfter={300}/>);
  assert.ok(!markup.includes('REALREF'));
  assert.match(markup, /Reveal Referral link/);
  let written = '';
  setClipboard(async v => { written = v; });
  let tree!: ReturnType<typeof create>;
  await act(async () => { tree = create(<LinkReveal value={link} label="Referral link" hideAfter={300}/>); });
  const button = (label: string) => tree.root.findByProps({ 'aria-label': label });
  await act(async () => { button('Reveal Referral link').props.onClick(); });
  assert.ok(JSON.stringify(tree.toJSON()).includes(link));
  await act(async () => { await new Promise(r => setTimeout(r, 350)); });
  assert.ok(!JSON.stringify(tree.toJSON()).includes(link));
  await act(async () => { await button('Copy link').props.onClick(); });
  assert.equal(written, link);
  assert.equal(tree.root.findByProps({ role: 'status' }).children.join(''), 'Link copied');
  await act(async () => { button('Reveal Referral link').props.onClick(); });
  await act(async () => { tree.update(<LinkReveal value="https://salon.test/other" label="Referral link"/>); });
  assert.ok(!JSON.stringify(tree.toJSON()).includes('https://salon.test/other'));
  assert.equal(tree.root.findAllByProps({ role: 'status' }).length, 0);
  await act(async () => { tree.unmount(); });
});

test('clipboard permission failure offers exact manual copy, without fake success; disabled controls do nothing', async () => {
  let writes = 0;
  setClipboard(async () => { writes++; throw new Error('denied'); });
  let tree!: ReturnType<typeof create>;
  await act(async () => { tree = create(<LinkReveal value={link} label="Referral link"/>); });
  await act(async () => { await tree.root.findByProps({ 'aria-label': 'Copy link' }).props.onClick(); });
  assert.match(tree.root.findByProps({ role: 'status' }).children.join(''), /Copy unavailable/);
  assert.equal(tree.root.findByType('textarea').props.value, link);
  await act(async () => { tree.update(<LinkReveal value={link} label="Referral link" disabled/>); });
  const button = tree.root.findByProps({ 'aria-label': 'Copy link' });
  assert.equal(button.props.disabled,true);
  await act(async () => { await button.props.onClick(); });
  assert.equal(writes,1);
  setClipboard();
  await assert.rejects(copyShareValue(link), /Clipboard unavailable/);
  await act(async () => { tree.unmount(); });
});
