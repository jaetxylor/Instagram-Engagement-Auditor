'use strict';

// Run after build:extension with Playwright installed. All navigation, assets and
// reads are intercepted. No login, live Instagram requests or real account data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require('playwright');

const engine = process.env.PLAYWRIGHT_BROWSER || 'chromium';
assert(['chromium', 'webkit'].includes(engine), 'Expected chromium or webkit');
const directory = path.resolve(__dirname, '..', 'dist', 'web-extension');
const asset = file => fs.readFileSync(path.join(directory, file), 'utf8');
const manifest = JSON.parse(asset('manifest.json'));
const content = manifest.content_scripts[0].js.map(asset).join('\n');
const origin = 'https://www.instagram.com';
const extension = 'https://extension.test';
const host = '#ig-engagement-auditor-v4';
const owner = '930000';
const html = '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline</title>';

const account = n => ({
  pk: String(1000 + n),
  username: 'reader_' + String(n).padStart(3, '0'),
  full_name: n === 1 ? '=Test formula' : n === 120 ? '<img src=x> A long name for a narrow screen' : 'Sample ' + n
});
const followers = Array.from({ length: 120 }, (_, i) => account(i + 1));
const following = [...followers.slice(0, 60), account(121), account(122), account(123)];
const posts = Array.from({ length: 15 }, (_, i) => ({
  pk: String(7000 + i), code: 'fixture_' + i, taken_at: 1750000000 - 86400 * i,
  like_count: i === 1 ? 0 : 7, comment_count: i === 2 ? 0 : 3
}));

function fixture(url) {
  function batch(data, key, size) {
    const from = Number(url.searchParams.get('max_id')) || 0;
    const more = from + size < data.length;
    return { [key]: data.slice(from, from + size), next_max_id: more ? String(from + size) : null, more_available: more };
  }
  const endpoint = url.pathname;
  if (endpoint === `/api/v1/friendships/${owner}/followers/`) return batch(followers, 'users', 50);
  if (endpoint === `/api/v1/friendships/${owner}/following/`) return batch(following, 'users', 50);
  if (endpoint === `/api/v1/feed/user/${owner}/`) return batch(posts, 'items', 6);
  const match = /^\/api\/v1\/media\/(\d+)\/(info|likers|comments)\/$/.exec(endpoint);
  if (match) {
    const i = Number(match[1]) - 7000;
    const post = posts[i];
    if (!post) return;
    if (match[2] === 'info') return { items: [post] };
    if (match[2] === 'likers') return {
      users: Array.from({ length: post.like_count }, (_, j) => j === 0 ? account(121) : account(i * 5 + j))
    };
    return { comments: Array.from({ length: post.comment_count }, (_, j) => ({
      pk: `${i}_${j}`, user: j === 0 ? { pk: owner, username: 'me' } : account(i + j)
    })) };
  }
  const profile = /^\/api\/v1\/users\/(112[1-3])\/info\/$/.exec(endpoint);
  if (profile) return { user: { pk: profile[1], follower_count: 123, following_count: 456 } };
}

async function intercept(context) {
  const calls = [], errors = [];
  let gate, failure;
  context.on('page', page => {
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', async dialog => {
      errors.push('Unexpected dialog: ' + dialog.message());
      await dialog.dismiss();
    });
  });
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() === 'GET') {
      if (url.origin === extension && /^\/(?:icons\/)?[\w.-]+\.(html|js|mjs|css|svg|png)$/.test(url.pathname)) {
        const file = path.join(directory, url.pathname.slice(1));
        if (fs.existsSync(file)) return route.fulfill({ path: file });
      }
      if (url.href === origin + '/') return route.fulfill({ contentType: 'text/html', body: html });
      const json = url.origin === origin && fixture(url);
      if (json) {
        calls.push(url.pathname);
        if (gate) {
          gate.arrival.resolve();
          await gate.release.promise;
        }
        const response = failure || { json };
        failure = undefined;
        return route.fulfill(response).catch(error => {
          if (!request.failure()) errors.push(error.message);
        });
      }
    }
    errors.push(`Unexpected request: ${request.method()} ${url}`);
    return route.abort();
  });
  return {
    calls, errors,
    failNext(response) { failure = response; },
    holdNext() {
      gate = { arrival: Promise.withResolvers(), release: Promise.withResolvers() };
      return () => Promise.race([gate.arrival.promise, new Promise((_, reject) => {
        setTimeout(() => reject(Error('Expected fixture request')), 5000).unref();
      })]);
    },
    release() { gate?.release.resolve(); gate = undefined; }
  };
}

// Chromium exposes a separate script world via CDP. Playwright WebKit uses
// the same bundled script in the synthetic page's own world.
async function inject(page) {
  const setup = `
    globalThis.browser = { runtime: {
      id: 'test-extension',
      onMessage: { addListener(fn) { globalThis.listener = fn; } }
    } };
    globalThis.dispatch = message => {
      let response;
      listener(message, { id: browser.runtime.id }, value => { response = value; });
      return response;
    };
    Object.defineProperty(navigator, 'canShare', { value: data => data.files?.length === 1 });
    Object.defineProperty(navigator, 'share', { value: async ({ files }) => {
      if (globalThis.cancelShare) {
        globalThis.cancelled = true;
        throw new DOMException('Cancelled', 'AbortError');
      }
      globalThis.sharedFile = files[0];
    } });
    // Compress fixture pacing only. Keep the production fetch timeout intact.
    const delay = globalThis.setTimeout;
    globalThis.setTimeout = (fn, ms, ...args) =>
      delay(fn, ms >= 850 && ms <= 11500 ? 5 : ms, ...args);
  `;
  let evaluate;
  if (engine === 'chromium') {
    const client = await page.context().newCDPSession(page);
    const frameId = (await client.send('Page.getFrameTree')).frameTree.frame.id;
    const { executionContextId } = await client.send('Page.createIsolatedWorld', { frameId, worldName: 'extension' });
    evaluate = async expression => {
      const { result, exceptionDetails } = await client.send('Runtime.evaluate', {
        expression, contextId: executionContextId, returnByValue: true, awaitPromise: true
      });
      if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
      return result.value;
    };
    await evaluate(setup);
    await evaluate(content);
    assert.equal(await page.evaluate(() => typeof globalThis.__IGA_EXTENSION_BRIDGE__), 'undefined');
  } else {
    evaluate = expression => page.evaluate(expression);
    await page.addScriptTag({ content: setup });
    await page.addScriptTag({ content });
  }
  assert.equal(await evaluate('typeof __IGA_EXTENSION_BRIDGE__.status'), 'function');
  return { evaluate, send: message => evaluate(`dispatch(${JSON.stringify(message)})`) };
}

async function launchFromPopup(context, send) {
  const popup = await context.newPage();
  await popup.exposeFunction('sendToTab', send);
  await popup.addInitScript(url => {
    globalThis.close = () => { document.documentElement.dataset.closed = 'true'; };
    globalThis.browser = {
      runtime: { id: 'test-extension', getURL: path => new URL(path, location.origin).href },
      tabs: {
        query: async () => [{ id: 1, url }],
        sendMessage: (id, message) => id === 1 && globalThis.sendToTab(message)
      }
    };
  }, origin + '/');
  await popup.goto(`${extension}/${manifest.action.default_popup}`);
  await popup.locator('#launch:enabled').tap();
  await popup.locator('html[data-closed]').waitFor();
  await popup.close();
}

async function download(page, selector) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator(selector).tap()]);
  assert.equal(await file.failure(), null);
  return fs.readFileSync(await file.path(), 'utf8');
}

async function checkLayout(page) {
  const overflowing = await page.locator('body,.app,.shell,.account,.toolbar,.topbar,.card,dialog[open]').evaluateAll(
    nodes => nodes.filter(node => node.clientWidth && node.scrollWidth > node.clientWidth + 1)
      .map(node => [node.className || node.tagName, node.scrollWidth, node.clientWidth])
  );
  assert.deepEqual(overflowing, [], 'Horizontal overflow at ' + JSON.stringify(page.viewportSize()));
}

const action = id => `[data-action="${id}"]`;
const quick = action('start') + '[data-preset="quick"]';
async function pauseAndResume(page, network, start, pause, resume, bridge) {
  const before = network.calls.length;
  const arrived = network.holdNext();
  await page.locator(start).tap();
  await arrived();
  // A second toolbar tap must return to the same in-progress audit.
  assert.equal((await bridge.send({ type: 'iga_v4_launch' })).open, true);
  assert.equal(await page.locator(host).count(), 1);
  await page.locator(action(pause)).tap();
  network.release();
  await page.locator(action(resume)).waitFor();
  await page.waitForTimeout(120);
  assert.equal(network.calls.length, before + 1, 'Paused scan must not read the next page');
  await page.locator(action(resume)).tap();
}

async function audit(page, network, bridge) {
  const at = selector => page.locator(selector);
  const tap = selector => at(selector).tap();
  const rows = at('#results .account');
  await at(quick).waitFor();
  await checkLayout(page);
  await at(quick).evaluate(button => button.click());
  await page.waitForTimeout(100);
  assert.equal(network.calls.length, 0, 'Opening, rendering and untrusted clicks must not start a scan');
  await pauseAndResume(page, network, quick, 'pause', 'resume', bridge);
  await at('#results').waitFor();
  const { calls } = network;
  assert.equal(calls.filter(url => url.endsWith('/likers/')).length, 11);
  assert.equal(calls.filter(url => url.endsWith('/comments/')).length, 11);
  assert.equal(calls.filter(url => url.endsWith('/info/')).length, 12);
  assert.equal(await at('#coverage-list .post').count(), 12);
  await checkLayout(page);

  const completedReads = calls.length;
  await tap('.hero summary');
  await at('#custom-low-pct').fill('0');
  await at('#custom-low-posts').fill('0');
  await tap(action('reclassify'));
  await tap('[data-filter="followers"]');
  assert.equal(await rows.count(), 100);
  await tap(action('more'));
  assert.equal(await rows.count(), 120);
  assert.equal(await at('#results img[src=x]').count(), 0);
  await checkLayout(page);
  await at('#sort').selectOption('username');
  await tap('#mutual-only');
  assert.equal(await rows.count(), 60);
  await tap('#mutual-only');
  await at('#search').pressSequentially('@reader_001');
  await at('#search').evaluate(input => {
    if (input.getRootNode().activeElement !== input) throw Error('Search lost focus when results updated');
  });
  assert.equal(await rows.count(), 1);
  await tap(action('expand'));
  await at('.account-detail').waitFor();
  assert.match(await rows.innerText(), /reader_001/);
  const csv = await download(page, action('export-csv'));
  assert.equal(csv.trim().split(/\r?\n/).length, 2);
  assert.match(csv, /'=Test formula/);
  await at('#search').fill('');
  await tap('[data-filter="nonfollowers"]');
  assert.equal(await rows.count(), 3);
  assert.equal(calls.length, completedReads, 'Filtering, reclassification and CSV export must be local');

  const { width, height } = page.viewportSize();
  await page.setViewportSize({ width: height, height: width });
  await checkLayout(page);
  await at('#ratio-scope').selectOption('nonfollowers');
  await pauseAndResume(page, network, action('ratio'), 'pause-ratio', 'resume-ratio', bridge);
  await at(action('show-ratios')).waitFor();
  await tap('[data-filter="ratioHigher"]');
  assert.equal(await rows.count(), 3);
  assert.equal(calls.filter(url => url.includes('/users/')).length, 4);
  await checkLayout(page);

  const json = await download(page, action('export-json'));
  const run = JSON.parse(json).audit;
  assert.equal(run.status, 'complete');
  assert.equal(run.source.accountId, owner);
  assert.equal(run.relationships.followers.length, 120);
  assert.equal(run.relationships.following.length, 63);
  assert.equal(run.classifications.length, 120);
  assert.equal(run.configuration.lowParticipationPercent, 0);
  assert.equal(run.configuration.lowEngagedPosts, 0);
  assert.equal(run.metrics.profileEngagementRate, 10 / 120 * 100);
  assert.equal(run.posts.length, 12);
  assert.equal(run.enrichments.profileCounts.length, 3);
  await tap(action('share-json'));
  const shared = await bridge.evaluate(`
    sharedFile.text().then(text => ({ name: sharedFile.name, type: sharedFile.type, text }))
  `);
  assert.match(shared.name, /\.json$/);
  assert.equal(shared.type, 'application/json');
  assert.deepEqual(JSON.parse(shared.text).audit, run);
  await bridge.evaluate('globalThis.cancelShare = true');
  await tap(action('share-json'));
  assert.equal(await bridge.evaluate('globalThis.cancelled'), true);
  assert.doesNotMatch(await at('.toast').textContent(), /could not share/i);
  await page.setViewportSize({ width, height });
  await tap(action('close'));
  await at(host).waitFor({ state: 'detached' });
  assert.equal((await bridge.send({ type: 'iga_v4_status' })).open, false);
  return json;
}

async function dashboard(page, json) {
  const at = selector => page.locator(selector);
  const tap = selector => at(selector).tap();
  const file = data => ({ name: 'report.json', mimeType: 'application/json', buffer: Buffer.from(data) });
  await page.addInitScript(() => {
    globalThis.browser = { runtime: { getURL: file => new URL(file, location.origin).href } };
  });
  await page.goto(extension + '/index.html');
  await tap('#get');
  await at('#nativeSetup').waitFor();
  for (const id of ['#devices', '#desktopSetup', '#mobileSetup', '#sourceDetails']) {
    assert.equal(await at(id).isVisible(), false, id + ' should be hidden in the extension');
  }
  assert.equal(await at('#source').textContent(), '');
  await tap('#scanner .close');
  await tap('#openBtn');
  await at('#latest').setInputFiles(file(json));
  await tap('#read');
  await at('#files').waitFor({ state: 'hidden' });
  assert.match(await at('#badge').innerText(), /4\./);
  assert.equal(await at('#metrics .metric:first-child strong').innerText(), '120');
  await checkLayout(page);
  await tap('[data-view=followers]');
  await at('#find').fill('@reader_001');
  assert.equal(await at('#listNote').innerText(), '1 account');
  assert.match(await download(page, '#save'), /'=Test formula/);
  await tap('#compareBtn');
  await at('#earlier').setInputFiles(file(json));
  await tap('#read');
  await at('#fileError:not(:empty)').waitFor();
  assert.match(await at('#fileError').innerText(), /same audit/);

  // A compact V3.1 snapshot of the same account. One retained ID has a
  // changed username and another was replaced, so exactly one row is new.
  const previous = {
    meta: { tool: 'Instagram Engagement Auditor', version: '3.1.0', accountId: owner, exportedAt: '2025-07-01T00:00:00.000Z' },
    followers: followers.map((user, i) => ({
      id: i === 119 ? '909090' : user.pk, username: i === 0 ? 'renamed' : user.username,
      fullName: user.full_name, mutual: i < 60, statusKey: 'active'
    })),
    relationships: { followers: 120, following: 63, mutuals: 60 },
    coverage: { level: 'high', overall: 100 },
    posts: [{ pk: '7000', code: 'fixture_0', date: '2025-06-15T15:06:40.000Z', likeCount: 7, commentCount: 3 }]
  };
  await at('#earlier').setInputFiles(file(JSON.stringify(previous)));
  await tap('#read');
  await at('#files').waitFor({ state: 'hidden' });
  await tap('[data-group=added]');
  assert.equal(await at('#listNote').innerText(), '1 account');
  await at('#filter').selectOption('removed');
  assert.equal(await at('#list tbody tr').count(), 1);
  assert.equal(await at('#list img').count(), 0);
  assert.match(await at('#list').innerText(), /<img src=x>/);
  await checkLayout(page);
}

// WebKit can resolve addCookies before a loaded tab sees the update.
// Finish each synthetic sign-in transition in that tab before invoking the extension.
async function fixtureSession(page, id) {
  assert.equal(new URL(page.url()).origin, origin);
  await page.evaluate(value => {
    document.cookie = value
      ? "ds_user_id=" + value + "; Path=/; Secure"
      : "ds_user_id=; Path=/; Secure; Max-Age=0";
  }, id);
  await page.waitForFunction(value => {
    const identity = document.cookie.split(/;\s*/).find(item => item.startsWith('ds_user_id='));
    return value ? identity === 'ds_user_id=' + value : !identity;
  }, id);
}

async function failures(page, network, bridge) {
  const send = name => bridge.send({ type: 'iga_v4_' + name });
  const at = selector => page.locator(selector);
  await send('launch');
  await at(action('custom')).tap();
  await at('#custom-post-limit').fill('2');
  await at('#custom-comments').uncheck();
  const first = network.holdNext();
  await at(action('start-custom')).tap();
  await first();
  await bridge.evaluate(`
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  `);
  network.release();
  await at(host).getByText(/paused while this tab was hidden/i).waitFor();
  await bridge.evaluate(`
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  `);
  const resumed = network.holdNext();
  await at(action('resume')).tap();
  await resumed();
  const beforeClose = network.calls.length;
  await send('close');
  await at(host).waitFor({ state: 'detached' });
  network.release();
  await page.waitForTimeout(150);
  assert.equal(network.calls.length, beforeClose, 'Closing the auditor must stop scanning');

  // A signed-out tab must not receive the previous account's saved state.
  await fixtureSession(page, null);
  await send('launch');
  await at(host).getByText(/Log in to instagram/i).first().waitFor();
  assert.equal(network.calls.length, beforeClose);
  await send('close');
  await fixtureSession(page, owner);
  await send('launch');
  await at(action('discard')).tap();
  const switched = network.holdNext();
  await at(quick).tap();
  await switched();
  await fixtureSession(page, '930001');
  network.release();
  await at(host).getByText(/account changed/i).waitFor();
  assert.equal(network.calls.length, beforeClose + 1, 'Account change must interrupt the scan');
  await send('close');
  await fixtureSession(page, owner);
  await send('launch');
  await at(action('clear-history')).tap();
  await at(action('confirm-clear')).tap();
  network.failNext({ status: 429, json: { message: 'feedback_required' } });
  await at(quick).tap();
  await at(host).getByText(/limited requests/i).first().waitFor();
  assert.equal(network.calls.length, beforeClose + 2, 'Rate limits must stop further reads');
  assert.equal(await at(action('export-json')).count(), 0);
  await send('close');
}

async function testDevice(browser, device, viewport) {
  const context = await browser.newContext({
    ...playwright.devices[device], viewport, isMobile: true, hasTouch: true, serviceWorkers: 'block', acceptDownloads: true
  });
  context.setDefaultTimeout(10000);
  const network = await intercept(context);
  const page = await context.newPage();
  try {
    await page.goto(origin + '/');
    await fixtureSession(page, owner);
    const bridge = await inject(page);
    assert.equal((await bridge.send({ type: 'iga_v4_status' })).open, false);
    assert.equal(await page.locator(host).count(), 0);
    await launchFromPopup(context, bridge.send);
    assert.equal((await bridge.send({ type: 'iga_v4_status' })).open, true);
    const json = await audit(page, network, bridge);
    await failures(page, network, bridge);
    await dashboard(page, json);
    assert.deepEqual(network.errors, []);
    console.log(`PASS ${engine} ${device} ${viewport.width}x${viewport.height} and rotated, ${network.calls.length} mocked reads`);
  } catch (error) {
    const state = await page.locator('.app, #fileError').first().innerText({ timeout: 300 }).catch(() => '');
    console.error('FAIL', engine, device, network.errors, network.calls.slice(-3), state.slice(0, 500));
    throw error;
  } finally {
    network.release();
    await context.close();
  }
}

(async () => {
  const browser = await playwright[engine].launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  try {
    const results = await Promise.allSettled([
      testDevice(browser, 'iPhone 13 Mini', { width: 375, height: 812 }),
      testDevice(browser, 'iPad Pro 11', { width: 834, height: 1194 })
    ]);
    for (const result of results) {
      if (result.status === 'rejected') {
        console.error(result.reason);
        process.exitCode = 1;
      }
    }
  } finally {
    await browser.close();
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
