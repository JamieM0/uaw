/* The main loop in a real browser: open, play, break something, see it at its moment, fix it, keep it.
   STUDIO_BROWSER is chromium, chrome, firefox or webkit. Without it, Playwright's Chromium is used, or
   an installed Chrome when there is none. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
/* One plain sentence, instead of the same stack trace from every test. */
const stop = (why) => {
  console.error(`\nThe browser tests did not run. ${why}\n`);
  process.exit(1);
};
const playwright = await import('playwright').catch(() => stop('Run "npm install" in web/ first.'));
const { NAME, OPTIONS } = await pickBrowser();
const ENGINE = playwright[NAME];
async function pickBrowser() {
  const wanted = process.env.STUDIO_BROWSER;
  const size = { viewport: { width: 1440, height: 900 } };
  /* Starting it is the only sure test: a machine can have just the headless part of a browser. */
  const starts = async (name, options) => {
    try {
      await (await playwright[name].launch(options)).close();
      return true;
    } catch {
      return false;
    }
  };
  if (wanted && !['chromium', 'chrome', 'firefox', 'webkit'].includes(wanted))
    stop(`STUDIO_BROWSER is "${wanted}". Use chromium, chrome, firefox or webkit.`);
  if (wanted && wanted !== 'chrome') {
    if (!(await starts(wanted))) stop(`Run "npx playwright install ${wanted}" in web/ first.`);
    return { NAME: wanted, OPTIONS: size };
  }
  if (!wanted && (await starts('chromium'))) return { NAME: 'chromium', OPTIONS: size };
  if (!(await starts('chromium', { channel: 'chrome' })))
    stop(
      wanted
        ? 'STUDIO_BROWSER is chrome, but Google Chrome is not installed.'
        : 'Run "npx playwright install chromium" in web/ first, or install Google Chrome.'
    );
  if (!wanted) console.log('Playwright’s Chromium is not installed, so the browser tests use Google Chrome.');
  return { NAME: 'chromium', OPTIONS: { ...size, channel: 'chrome' } };
}
const TYPES = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.png': 'image/png'
};
let server;
let url;
before(async () => {
  server = createServer(async (q, r) => {
    let path = normalize(join(ROOT, decodeURIComponent(new URL(q.url, 'http://x').pathname)));
    try {
      if (!path.startsWith(ROOT)) throw 0;
      /* As the live site does: /studio is studio.html. */
      const body = await readFile(path).catch((error) => {
        if (extname(path)) throw error;
        path += '.html';
        return readFile(path);
      });
      r.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
      r.end(body);
    } catch {
      r.writeHead(404);
      r.end();
    }
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  url = `http://localhost:${server.address().port}/studio`;
});
after(() => {
  server?.closeAllConnections();
  server?.close();
});

/* A fresh visitor with a profile on disk (private windows keep nothing), and a test that fails on any error the page reports. */
const visit = (name, run, blocked, held, asked = true, timeout = 60000) =>
  test(name, { timeout }, async () => {
    const profile = await mkdtemp(join(tmpdir(), 'studio-smoke-'));
    const context = await ENGINE.launchPersistentContext(profile, OPTIONS);
    /* The first launch asks how Studio should look. Here that is answered already, but a look that the
       test chose stays. */
    if (asked)
      await context.addInitScript(() => {
        try {
          localStorage['workspec-studio-look'] ??= 'standard';
        } catch {
          /* A sandboxed frame has no storage. */
        }
      });
    const errors = [];
    await context.route(/googletagmanager|google-analytics/, (r) =>
      r.fulfill({ status: 200, contentType: 'text/javascript', body: '' })
    );
    if (blocked) await context.route(blocked, (r) => r.abort());
    /* held: requests that get no answer until the test says so. */
    let release;
    const released = new Promise((done) => {
      release = done;
    });
    if (held)
      await context.route(held, async (r) => {
        await released;
        await r.continue().catch(() => {});
      });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error' && !(blocked && /Failed to load resource|Cross-Origin|Blocked/.test(m.text())))
        errors.push(m.text());
    });
    try {
      await load(page);
      await run(page, release);
      assert.deepEqual(errors, []);
    } finally {
      release();
      await context.close();
      await rm(profile, { recursive: true, force: true });
    }
  });
/* A visitor whom Studio has not asked yet. */
const firstLaunch = (name, run) => visit(name, run, undefined, undefined, false);
const load = async (page) => {
  await page.goto(url);
  await page.waitForFunction(() => document.body.dataset.ready);
};
const files = (page) => page.evaluate(() => ({ ...WorkSpecStudio.studio.project.files }));
const clock = (page) => page.evaluate(() => WorkSpecStudio.studio.time);
const go = (page, name) => page.locator('#head nav').getByText(name, { exact: true }).click();
const saved = (page, words) =>
  page.waitForFunction((w) => document.querySelector('.saved')?.textContent.includes(w), words);

visit('a first visit plays a sample in two clicks, with one playhead', async (page) => {
  await page.locator('[data-act=open-demo]').click();
  await page.locator('.playbtn').click();
  const from = await clock(page);
  await page.waitForFunction((t) => WorkSpecStudio.studio.time > t + 2, from);
  await page.locator('.playbtn').click();
  const [above, below] = await page.evaluate(() =>
    ['.tl .head-line', '.strip .head-line'].map((q) => document.querySelector(q).getBoundingClientRect().left)
  );
  assert.ok(Math.abs(above - below) < 1, `The playheads are ${Math.abs(above - below)}px apart`);
});

const lookNow = (page) =>
  page.evaluate(() => [
    document.documentElement.dataset.look || 'standard',
    localStorage['workspec-studio-look'],
    getComputedStyle(document.documentElement).getPropertyValue('--surface').trim()
  ]);
const question = (page) => page.locator('.dialog.looks');

firstLaunch('the first launch asks for a look once, shows both, and Escape keeps Standard', async (page) => {
  assert.equal(await question(page).count(), 1);
  assert.match(await question(page).innerText(), /change this later in Settings/);
  /* Each example is drawn with the tokens of its own look. */
  const grounds = await page
    .locator('.look-show .sheet')
    .evaluateAll((all) => all.map((node) => getComputedStyle(node).boxShadow));
  assert.equal(new Set(grounds).size, 2);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.dialog').count(), 0);
  assert.deepEqual((await lookNow(page)).slice(0, 2), ['standard', 'standard']);
  await load(page);
  assert.equal(await page.locator('.dialog').count(), 0);
});

firstLaunch('leaving the question alone keeps Standard, and it does not come back', async (page) => {
  assert.equal(await question(page).count(), 1);
  await load(page);
  assert.equal(await page.locator('.dialog').count(), 0);
  assert.deepEqual((await lookNow(page)).slice(0, 2), ['standard', 'standard']);
});

firstLaunch('one click chooses Standard', async (page) => {
  await question(page).locator('[data-arg=standard]').click();
  assert.equal(await page.locator('.dialog').count(), 0);
  assert.deepEqual((await lookNow(page)).slice(0, 2), ['standard', 'standard']);
});

firstLaunch('one click chooses Quiet, and a reload has it before anything is painted', async (page) => {
  const [, , before] = await lookNow(page);
  await question(page).locator('[data-arg=quiet]').click();
  assert.equal(await page.locator('.dialog').count(), 0);
  const [look, kept, after] = await lookNow(page);
  assert.deepEqual([look, kept], ['quiet', 'quiet']);
  assert.notEqual(after, before);
  /* Studio's own code is held back, so only the script in the head of the page can have set the look. */
  let go;
  const held = new Promise((done) => {
    go = done;
  });
  await page.route(/studio\/app\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await page.reload({ waitUntil: 'commit' });
  await page.waitForSelector('#app', { state: 'attached' });
  assert.deepEqual(await lookNow(page), ['quiet', 'quiet', after]);
  assert.equal(await page.evaluate(() => document.body.dataset.ready), undefined);
  go();
  await page.waitForFunction(() => document.body.dataset.ready);
  assert.equal(await page.locator('.dialog').count(), 0);
});

visit('Settings and Search change the look', async (page) => {
  assert.equal(await page.locator('.dialog').count(), 0);
  await page.evaluate(() => WorkSpecStudio.run('settings'));
  await page.locator('.dialog [data-act=pick-look][data-arg=quiet]').click();
  assert.equal(
    await page.locator('.dialog [data-act=pick-look][data-arg=quiet]').getAttribute('aria-pressed'),
    'true'
  );
  assert.deepEqual((await lookNow(page)).slice(0, 2), ['quiet', 'quiet']);
  await page.locator('.dialog footer [data-act=dismiss]').click();
  await load(page);
  assert.equal((await lookNow(page))[0], 'quiet');
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('quiet');
  await page.locator('#found').getByText('Change look').click();
  assert.deepEqual((await lookNow(page)).slice(0, 2), ['standard', 'standard']);
});

visit('the old address arrives at /studio with everything that followed it', async (page) => {
  await page.goto(url.replace(/studio$/, 'playground?from=old#here'));
  await page.waitForFunction(() => document.body.dataset.ready);
  const { pathname, search, hash } = new URL(page.url());
  assert.deepEqual([pathname, search, hash], ['/studio', '?from=old', '#here']);
});

visit('before the run starts, an object shows the values it was written with', async (page) => {
  await page.evaluate(() => WorkSpecStudio.run('tutorial'));
  await page.waitForFunction(() => WorkSpecStudio.studio.lesson);
  await page.locator('#main').getByText('Objects', { exact: true }).first().click();
  await page.locator('#main .rowlink').filter({ hasText: 'Boxes' }).first().click();
  await page.waitForFunction(() =>
    /Quantity\s*2/.test(document.querySelector('[data-key=object-now]')?.textContent || '')
  );
});

visit('an edit breaks a constraint; its moment, and the fix, are each one click away', async (page) => {
  await page.locator('[data-act=open-demo]').click();
  const before = await files(page);
  await page.locator('.tl .task[data-bar="run_pre_vacuum_cycle"]').click();
  const duration = page.locator('#side [data-set=duration]');
  await duration.fill('5m');
  await duration.press('Tab');
  await page.waitForFunction(() => /1 problem/.test(document.querySelector('.health').textContent));
  assert.match((await files(page)).start, /"duration": "5m"/);
  await page.locator('.health').click();
  assert.match(await page.locator('.pdet').innerText(), /minimum_exposure/);
  await page.locator('.pdet [data-act=go-problem]').click();
  assert.equal(await clock(page), 10 * 60 + 15);
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('ControlOrMeta+z');
  await page.waitForFunction(() => /No problems/.test(document.querySelector('.health').textContent));
  assert.deepEqual(await files(page), before);
});

visit('a first task can name its performer, and one undo removes both', async (page) => {
  await page.locator('[data-act=new]').first().click();
  await page.locator('.dialog input').first().fill('Tea');
  await page.locator('.dialog [type=submit]').click();
  await page.waitForSelector('#head .crumb.name');
  const before = await files(page);
  await page.locator('[data-act=add-task]').first().click();
  await page.locator('.dialog [name=name]').fill('Boil water');
  await page.locator('.dialog [name=person]').fill('Ann');
  await page.locator('.dialog [type=submit]').click();
  await page.waitForSelector('.table .rowlink');
  assert.match(await page.locator('.health').innerText(), /No problems/);
  assert.match((await files(page)).start, /"actor_id": "ann"/);
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('ControlOrMeta+z');
  assert.deepEqual(await files(page), before);

  /* Left empty, the field asks for the performer, and nothing is added. */
  await page.locator('[data-act=add-task]').first().click();
  await page.locator('.dialog [name=name]').fill('Boil water');
  await page.keyboard.press('Enter');
  const who = page.locator('.dialog [name=person]');
  assert.equal(await who.getAttribute('aria-invalid'), 'true');
  assert.match(await page.locator('.dialog .error').innerText(), /who or what/);
  assert.deepEqual(await files(page), before);
  await page.keyboard.type('Ann');
  assert.equal(await who.getAttribute('aria-invalid'), null);
  await page.keyboard.press('Enter');
  await page.waitForSelector('.table .rowlink');

  /* Nobody is a choice. It is one problem in plain words, put right where it is shown. */
  await page.locator('[data-act=add-task]').first().click();
  await page.locator('.dialog [name=name]').fill('Pour the tea');
  await page.locator('.dialog [name=performer]').selectOption({ label: 'Nobody yet' });
  await page.locator('.dialog [type=submit]').click();
  await page.locator('.health').getByText('1 problem').click();
  assert.match(await page.locator('.pdet h2').innerText(), /has no performer/);
  /* WorkSpec's own words are for whoever asks. */
  assert.doesNotMatch(await page.locator('.pdet').innerText(), /task\.actor|actor_id/);
  await page.getByText('Technical details').click();
  assert.match(await page.locator('.reports').innerText(), /task\.actor\.type/);
  await page.getByText('Technical details').click();
  assert.equal(await page.locator('.reports').count(), 0);
  await page.locator('.fix [data-act=new-performer]').click();
  await page.locator('.dialog input').fill('Ben');
  await page.locator('.dialog [type=submit]').click();
  await page.waitForFunction(() => /No problems/.test(document.querySelector('.health').textContent));
});

visit('what a field cannot use stays in it, with the reason, until it is put right', async (page) => {
  await page.locator('[data-act=open-demo]').click();
  const before = await files(page);
  await page.locator('.tl .task[data-bar="run_pre_vacuum_cycle"]').click();
  const duration = page.locator('#side [data-set=duration]');
  const was = await duration.inputValue();
  for (const typed of ['banana', '0']) {
    await duration.fill(typed);
    await duration.press('Tab');
    assert.equal(await duration.inputValue(), typed);
    assert.equal(await duration.getAttribute('aria-invalid'), 'true');
    const reason = page.locator(`#${await duration.getAttribute('aria-describedby')}`);
    assert.match(await reason.innerText(), /30 or 1h 15m/);
    assert.equal(await page.locator('#toast').innerText(), '');
  }
  await duration.press('Escape');
  assert.equal(await duration.inputValue(), was);
  assert.equal(await duration.getAttribute('aria-invalid'), null);
  assert.deepEqual(await files(page), before);
  await duration.fill('banana');
  await duration.press('Tab');
  await duration.fill('16m');
  await duration.press('Tab');
  await page.waitForFunction(() => /"duration": "16m"/.test(WorkSpecStudio.studio.project.files.start));
  assert.equal(await duration.getAttribute('aria-invalid'), null);
});

visit('a section of a panel stays folded after a reload', async (page) => {
  await page.locator('[data-act=open-demo]').click();
  await page.locator('.tl .task[data-bar="run_pre_vacuum_cycle"]').click();
  const heading = page.locator('#side [data-act=fold]').first();
  assert.equal(await heading.getAttribute('aria-expanded'), 'true');
  await heading.click();
  /* Studio opens the last project again. */
  await load(page);
  await page.locator('.tl .task[data-bar="run_pre_vacuum_cycle"]').click();
  assert.equal(await heading.getAttribute('aria-expanded'), 'false');
});

visit(
  'a full day of work fits on a laptop, and a larger screen shows more of it, not larger',
  async (page) => {
    const inside = (selector) =>
      page.evaluate(
        (query) =>
          [...document.querySelectorAll(query)].filter((node) => {
            const frame = node.closest('.tl, .work, .side-body').getBoundingClientRect();
            const box = node.getBoundingClientRect();
            return box.height && box.top >= frame.top && box.bottom <= frame.bottom + 1;
          }).length,
        selector
      );
    const sizes = () =>
      page.evaluate(() => [
        getComputedStyle(document.documentElement).fontSize,
        getComputedStyle(document.querySelector('.table td')).fontSize,
        document.querySelector('.table tbody tr').getBoundingClientRect().height
      ]);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.locator('[data-act=open-sample][data-arg=restaurant_kitchen]').first().click();
    await page.waitForSelector('.table tbody tr');
    assert.equal(await inside('.table tbody tr'), 18);
    const small = await sizes();
    assert.ok(small[2] <= 32, `A row is ${small[2]}px high`);
    await go(page, 'Simulate');
    await page.waitForSelector('.tl .state');
    assert.equal(await inside('.tl .lane'), 9);
    assert.ok((await inside('.tl .state')) >= 6);
    const tracks = await inside('.tl .state');
    await page.setViewportSize({ width: 2560, height: 1440 });
    await page.waitForTimeout(300);
    assert.ok((await inside('.tl .state')) >= tracks);
    await go(page, 'Model');
    assert.deepEqual(await sizes(), small);
  }
);

visit(
  'every choice in a list of performers is a performer, and naming a new one is a button',
  async (page) => {
    await page.locator('[data-act=open-demo]').click();
    await page.locator('.tl .task[data-bar="load_steriliser"]').click();
    const list = page.locator('#side [data-set=give-performer]');
    const values = await list.locator('option').evaluateAll((all) => all.map((option) => option.value));
    for (const value of values.reverse()) {
      await list.selectOption(value);
      assert.equal(await page.locator('.dialog').count(), 0, `Choosing “${value}” opened a dialog`);
    }
    await page.locator('#side [data-act=new-performer]').click();
    await page.locator('.dialog input').fill('Night Operator');
    await page.locator('.dialog [type=submit]').click();
    await page.waitForFunction(() =>
      /"actor_id": "night_operator"/.test(WorkSpecStudio.studio.project.files.start)
    );
  }
);

visit('an empty project offers starting points that make a project with no problems', async (page) => {
  await page.locator('[data-act=new]').first().click();
  await page.locator('.dialog input').first().fill('Tea');
  await page.locator('.dialog [type=submit]').click();
  await page.waitForSelector('#head .crumb.name');
  const before = await files(page);
  await page.locator('[data-act=start-work]').nth(1).click();
  await page.waitForSelector('.table .rowlink');
  await page.locator('.bar [role=tab]').getByText('Physical').click();
  await page.locator('[data-act=start-places]').first().click();
  await page.waitForSelector('.room');
  assert.match(await page.locator('.health').innerText(), /No problems/);
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press('ControlOrMeta+z');
  await page.keyboard.press('ControlOrMeta+z');
  assert.deepEqual(await files(page), before);
});

visit(
  'every starting point of every empty view makes a sound project, and one undo takes it back',
  async (page) => {
    await page.locator('[data-act=new]').first().click();
    await page.locator('.dialog [type=submit]').click();
    await page.waitForSelector('#head .crumb.name');
    const before = await files(page);
    const show = (screen, view) =>
      page.evaluate(
        ([screen, view]) => {
          const { studio, render } = window.WorkSpecStudio;
          studio.screen = screen;
          studio.view[screen] = view;
          render();
        },
        [screen, view]
      );
    for (const [screen, view, act] of [
      ['model', 'process', 'start-work'],
      ['model', 'physical', 'start-places'],
      ['model', 'digital', 'start-digital'],
      ['model', 'displays', 'start-display'],
      ['simulate', 'rules', 'start-rule']
    ]) {
      await show(screen, view);
      const all = page.locator(`.starters [data-act=${act}]`);
      assert.equal(await all.count(), 6, `${view} fills its rows`);
      assert.equal(await page.locator('.begin').evaluate((n) => n.getBoundingClientRect().left), 0);
      for (let index = 0; index < 6; index++) {
        const name = await all.nth(index).locator('b').last().innerText();
        await all.nth(index).click();
        /* These two are written by hand: they open the form for it. */
        if (await page.locator('.dialog').count()) {
          assert.ok(view === 'rules' && index > 3, `${name} opens a form`);
          assert.equal(
            await page.locator('.dialog [name=kind]:checked').getAttribute('value'),
            index === 4 ? 'model' : 'write'
          );
          await page.keyboard.press('Escape');
          await page.waitForSelector('.dialog', { state: 'detached' });
          continue;
        }
        assert.notDeepEqual(await files(page), before, name);
        /* A rule waits for something to run, and the package says so. */
        assert.deepEqual(
          await page.evaluate(() => window.WorkSpecStudio.problems().map((problem) => problem.message)),
          view === 'rules' ? ['Rules cannot be tested yet, because there are no tasks to run'] : [],
          name
        );
        await page.evaluate(() => window.WorkSpecStudio.run('undo'));
        assert.deepEqual(await files(page), before, `${name} is one undo step`);
        await show(screen, view);
      }
    }
  }
);

visit('a plan stays in sight when a panel opens beside it, in the smallest window too', async (page) => {
  const cut = () =>
    page.evaluate(() => {
      const floor = document.querySelector('.floor').getBoundingClientRect();
      return [...document.querySelectorAll('.room')]
        .filter((room) => {
          const box = room.getBoundingClientRect();
          return box.left < floor.left || box.right > floor.right + 1 || box.bottom > floor.bottom + 1;
        })
        .map((room) => room.dataset.box);
    });
  await page.locator('[data-act=open-demo]').click();
  await go(page, 'Model');
  await page.locator('.bar [role=tab]').getByText('Physical').click();
  await page.locator('.outline [data-act=select-location]').last().click();
  await page.waitForSelector('#side [data-set=name]');
  await page.waitForTimeout(400);
  assert.deepEqual(await cut(), []);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.waitForTimeout(400);
  assert.deepEqual(await cut(), []);
});

visit('a window that is too narrow says so, and opens Studio at its least width when asked', async (page) => {
  await page.locator('[data-act=open-demo]').click();
  await page.setViewportSize({ width: 1023, height: 768 });
  const notice = page.getByRole('heading', { name: 'Studio is built for a desktop browser' });
  await notice.waitFor();
  assert.equal(await page.locator('#app').isVisible(), false);
  await page.setViewportSize({ width: 1024, height: 768 });
  assert.equal(await notice.isVisible(), false);
  await page.waitForSelector('.tl .task');
  await page.setViewportSize({ width: 800, height: 700 });
  await page.getByRole('button', { name: 'Continue anyway' }).click();
  assert.equal(await notice.isVisible(), false);
  assert.equal(await page.locator('#app').evaluate((app) => app.offsetWidth), 1024);
  await load(page);
  assert.equal(await notice.isVisible(), false);
});

visit('a click anywhere on a row opens its inspector, and a link in the row still works', async (page) => {
  await page.locator('[data-act=open-demo]').click();
  await go(page, 'Model');
  await page.locator('.table tbody tr').nth(2).locator('td').nth(2).click();
  assert.equal(await page.evaluate(() => WorkSpecStudio.studio.selection.id), 'ultrasonic_cleaning');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => WorkSpecStudio.studio.selection.id), 'rinse_and_dry');
  const link = page.locator('.table [data-act=show-changes]').first();
  const id = await link.getAttribute('data-arg');
  await link.click();
  assert.equal(await page.evaluate(() => WorkSpecStudio.studio.selection.id), id);
  await page.locator('#side [data-act=edit-changes]').click();
  assert.equal(await page.evaluate(() => WorkSpecStudio.studio.sidePanel), 'source');
});

visit('work kept in the browser is there after a reload', async (page) => {
  await page.locator('[data-act=open-demo]').click();
  await go(page, 'Model');
  await page.locator('[data-act=select-task][data-arg="load_steriliser"]').first().click();
  const duration = page.locator('#side [data-set=duration]');
  await duration.fill('11m');
  await duration.press('Tab');
  await saved(page, 'Saved in this browser');
  const kept = await files(page);
  await load(page);
  await page.waitForSelector('#head .crumb.name');
  assert.deepEqual(await files(page), kept);
  assert.match(kept.start, /"duration": "11m"/);
});

/* Makes a project in this browser, and adds a task to it with the dialog. */
const emptyProject = async (page, name) => {
  await page.evaluate(() => WorkSpecStudio.run('new'));
  await page.locator('.dialog [name=name]').fill(name);
  await page.locator('.dialog [type=submit]').click();
  await page.waitForFunction((n) => document.querySelector('.crumb.name')?.textContent.includes(n), name);
};
const addTask = async (page, name) => {
  await page.locator('[data-act=add-task]').first().click();
  await page.locator('.dialog [name=name]').fill(name);
  const person = page.locator('.dialog [name=person]');
  if (await person.count()) await person.fill('Baker');
  await page.locator('.dialog [type=submit]').click();
  await page.waitForFunction(() => !document.querySelector('.dialog') || WorkSpecStudio.store.clash);
};
const taskIds = (page) =>
  page.evaluate(() =>
    JSON.parse(WorkSpecStudio.studio.project.files.start).simulation.process.tasks.map((task) => task.id)
  );
/* Another program: it writes the file and tells Studio nothing. */
const outside = (page, name, text) =>
  page.evaluate(
    async ([file, add]) => {
      const handle = await WorkSpecStudio.studio.project.dir.getFileHandle(file, { create: true });
      const was = await (await handle.getFile()).text();
      const writer = await handle.createWritable();
      await writer.write(add.task ? was.replace('"tasks": [', `"tasks": [${add.task},`) : was + add.text);
      await writer.close();
    },
    [name, text]
  );
const task = (id) => ({ task: JSON.stringify({ id, start: '12:00', duration: '5m' }) });

visit('two tabs on one project see each other’s work, and neither loses any', async (page) => {
  await emptyProject(page, 'Shared');
  await addTask(page, 'From one');
  await saved(page, 'Saved in this browser');
  const other = await page.context().newPage();
  await load(other);
  assert.deepEqual(await taskIds(other), ['from_one']);
  await addTask(other, 'From two');
  await page.waitForFunction(() => /from_two/.test(WorkSpecStudio.studio.project.files.start));
  await other.close();
  await page.locator('[data-act=select-task][data-arg=from_one]').first().click();
  await page.locator('#side [data-set=duration]').fill('45m');
  await page.locator('#side [data-set=duration]').press('Tab');
  await saved(page, 'Saved in this browser');
  await load(page);
  await page.waitForSelector('#head .crumb.name');
  assert.deepEqual((await taskIds(page)).sort(), ['from_one', 'from_two']);
  assert.match((await files(page)).start, /"duration": "45m"/);
});

visit('files changed outside Studio are loaded, or offered beside unsaved work', async (page) => {
  await emptyProject(page, 'On disk');
  await addTask(page, 'First');
  await saved(page, 'Saved in this browser');
  /* Nothing unsaved here: each of the four files is simply read again. */
  await outside(page, 'start.workspec.json', task('from_disk'));
  for (const file of ['changes', 'generator', 'constraints'])
    await outside(page, `${file}.workspec.js`, { text: `\n// ${file} from disk\n` });
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await page.waitForFunction(() => /from_disk/.test(WorkSpecStudio.studio.project.files.start));
  for (const file of ['changes', 'generator', 'constraints'])
    assert.match((await files(page))[file], new RegExp(`// ${file} from disk`));
  assert.match(await page.locator('#toast').innerText(), /outside Studio/);
  assert.equal(await page.locator('.dialog').count(), 0);

  /* An edit here meets a change there. Nothing is written until someone chooses. */
  const stored = () =>
    page.evaluate(async () =>
      (await (await WorkSpecStudio.studio.project.dir.getFileHandle('start.workspec.json')).getFile()).text()
    );
  await outside(page, 'start.workspec.json', task('second_from_disk'));
  const before = await stored();
  await addTask(page, 'Mine');
  const choice = page.locator('.dialog').filter({ hasText: 'has two versions' });
  await choice.waitFor();
  assert.equal(await stored(), before);
  assert.match(await page.locator('.saved').innerText(), /Not saved/);
  await choice.getByRole('button', { name: 'Load the newer version' }).click();
  await page.waitForFunction(() => /second_from_disk/.test(WorkSpecStudio.studio.project.files.start));
  assert.ok(!(await taskIds(page)).includes('mine'));
  const kept = await page.evaluate(async () => {
    const [last] = WorkSpecStudio.studio.project.checkpoints.slice(-1);
    return (await WorkSpecStudio.store.readCheckpoint(last.id)).start;
  });
  assert.match(kept, /"mine"/);

  /* The other choice: a project of its own, and the stored one stays as it is. */
  await outside(page, 'start.workspec.json', task('third_from_disk'));
  const theirs = await stored();
  await addTask(page, 'Mine again');
  await page.getByRole('button', { name: 'Keep mine as a copy' }).click();
  await page.waitForFunction(() => WorkSpecStudio.studio.project.name === 'On disk copy');
  assert.ok((await taskIds(page)).includes('mine_again'));
  await page.evaluate(async () => {
    const row = (await WorkSpecStudio.store.list()).find((project) => project.name === 'On disk');
    WorkSpecStudio.enter(await WorkSpecStudio.store.open(row.id));
  });
  assert.equal((await files(page)).start, theirs);
});

visit('an edit is kept however soon the page closes after it', async (page) => {
  await emptyProject(page, 'In a hurry');
  for (const wait of [0, 40, 150]) {
    await addTask(page, `After ${wait}`);
    await page.waitForTimeout(wait);
    await load(page);
    await page.waitForSelector('#head .crumb.name');
    assert.ok((await taskIds(page)).includes(`after_${wait}`), `lost after ${wait} ms`);
  }
  /* A field that still has the cursor, and the first change to a sample. */
  await page.locator('[data-act=select-task][data-arg=after_0]').first().click();
  await page.locator('#side [data-set=duration]').fill('77m');
  await load(page);
  await page.waitForSelector('#head .crumb.name');
  assert.match((await files(page)).start, /"duration": "77m"/);
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
  await page.locator('[data-act=select-task]').first().click();
  await page.locator('#side [data-set=name]').fill('Weigh it all');
  await page.locator('#side [data-set=name]').press('Tab');
  await load(page);
  await page.waitForSelector('#head .crumb.name');
  assert.match((await files(page)).start, /Weigh it all/);
  assert.notEqual(await page.evaluate(() => WorkSpecStudio.studio.project.place), 'sample');
});

visit('while the Starting State cannot be read, nothing takes input that would be lost', async (page) => {
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
  await page.locator('[data-act=select-task]').first().click();
  const good = (await files(page)).start;
  /* Another program leaves out a comma, or puts it back. */
  const type = (text) =>
    page.evaluate((next) => {
      WorkSpecStudio.studio.project.files.start = next;
      WorkSpecStudio.recompute();
      WorkSpecStudio.render();
    }, text);

  /* A form that was already open keeps what is in it. */
  await page.evaluate(() => WorkSpecStudio.run('add-task'));
  await page.locator('.dialog [name=name]').fill('Dust the bench');
  await type(good.replace('"domain": "Bakery Operations",', '"domain": "Bakery Operations"'));
  await page.locator('.dialog [type=submit]').click();
  assert.match(await page.locator('.dialog-error').innerText(), /Fix line 6 of the Starting State first/);
  assert.equal(await page.locator('.dialog [name=name]').inputValue(), 'Dust the bench');
  await page.keyboard.press('Escape');

  /* A new one does not open. It says what to do, and goes there. */
  await page.evaluate(() => WorkSpecStudio.run('add-task'));
  assert.equal(await page.locator('.dialog [name=name]').count(), 0);
  assert.match(await page.locator('.dialog h2').innerText(), /Fix line 6 first/);
  await page.keyboard.press('Escape');

  /* A field keeps what was typed, and takes it once the file can be read. */
  const length = page.locator('#side [data-set=duration]');
  await length.fill('41m');
  await length.press('Tab');
  assert.equal(await length.inputValue(), '41m');
  assert.match(await page.locator('#side .error').innerText(), /Fix line 6/);
  await type(good);
  await length.press('Enter');
  await page.waitForFunction(() => /"duration": "41m"/.test(WorkSpecStudio.studio.project.files.start));
  assert.equal(await page.locator('#side .error').count(), 0);
});

visit(
  'a form says what a task changes, and its sentences can be edited, deleted and undone',
  async (page) => {
    await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
    await page.locator('[data-act=select-task][data-arg=measure_flour]').first().click();
    const section = page.locator('#side [data-key=task-changes]');
    const rows = section.locator('.does-row');
    assert.deepEqual(await rows.allInnerTexts(), ['Baker becomes working']);
    const before = (await files(page)).changes;

    await section.getByRole('button', { name: 'Add change' }).click();
    const form = page.locator('.dialog');
    await form.locator('[name=target]').selectOption('flour');
    await form.locator('[name=property]').selectOption('quantity');
    await form.locator('[name=how]').selectOption('down');
    await form.locator('[type=submit]').click();
    assert.match(await form.locator('.error').innerText(), /Enter a number/);
    await form.locator('[name=value]').fill('3');
    assert.equal(
      await form.locator('[data-say]').innerText(),
      'When Measure flour finishes, Flour quantity goes down by 3 kg.'
    );
    await form.locator('[type=submit]').click();
    await form.waitFor({ state: 'detached' });
    assert.deepEqual(await rows.allInnerTexts(), [
      'Baker becomes working',
      'Flour quantity goes down by 3 kg'
    ]);
    assert.match((await files(page)).changes, /change\("flour", "quantity", -3\);/);
    /* It is a Change like any other: the run has it. */
    assert.equal(
      await page.evaluate(
        () => WorkSpecStudio.studio.model.series.get(`flour${WorkSpecStudio.KEY}quantity`).points[1].value
      ),
      47
    );

    /* The keyboard alone: open it, and make it a move that lasts only while the task runs. */
    await rows.nth(1).press('Enter');
    await form.getByRole('button', { name: 'Only while it runs' }).press('Enter');
    await form.locator('[name=property]').selectOption('location');
    await form.locator('[name=value]').selectOption('oven_area');
    await form.locator('[type=submit]').press('Enter');
    await form.waitFor({ state: 'detached' });
    assert.deepEqual(await rows.allInnerTexts(), ['Baker becomes working', 'Flour moves to Oven Area']);
    assert.match((await files(page)).changes, /move\("flour", "oven_area", \{ temporary: true \}\);/);

    await section.getByRole('button', { name: /^Delete: Flour/ }).click();
    assert.equal(await rows.count(), 1);
    for (let step = 0; step < 3; step++) await page.evaluate(() => WorkSpecStudio.run('undo'));
    assert.equal((await files(page)).changes, before);
  }
);

visit('a rule opens again in the form that made it, and can be copied and deleted', async (page) => {
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
  const before = (await files(page)).constraints;
  await page.evaluate(() => WorkSpecStudio.run('add-rule'));
  const form = page.locator('.dialog');
  await form.locator('[name=object]').selectOption('flour');
  await form.locator('[type=submit]').click();
  await form.waitFor({ state: 'detached' });
  const row = page.locator('.table tbody tr').filter({ hasText: 'Flour quantity never drops below 0' });
  assert.match(await row.innerText(), /Holds/);
  await row.locator('.rowlink').click();
  assert.equal(await form.locator('h2').innerText(), 'Edit rule');
  await form.locator('[name=value]').fill('48');
  await form.locator('[type=submit]').click();
  await form.waitFor({ state: 'detached' });
  const changed = page.locator('.table tbody tr').filter({ hasText: 'Flour quantity never drops below 48' });
  assert.match(await changed.innerText(), /Breaks at 07:15/);
  assert.match(await changed.innerText(), /flour\.min_quantity/);

  /* A copy begins in the form, and is added only when it is wanted. */
  await changed.locator('[data-act=rule-menu]').click();
  await page.getByRole('menuitem', { name: 'Duplicate' }).click();
  await form.locator('[name=value]').fill('10');
  await form.locator('[type=submit]').click();
  await form.waitFor({ state: 'detached' });
  assert.equal(await page.locator('.table tbody tr').filter({ hasText: 'Flour quantity' }).count(), 2);
  for (let left = 2; left; left--) {
    await page.locator('[data-act=rule-menu][data-arg^="flour"]').first().click();
    await page.getByRole('menuitem', { name: 'Delete' }).click();
  }
  assert.equal((await files(page)).constraints, before);

  /* A rule that someone wrote opens as code, and has the same menu. */
  await page.locator('[data-act=rule-menu][data-arg="bread.recipe"]').click();
  assert.deepEqual(await page.locator('[role=menuitem]').allInnerTexts(), [
    'Edit code',
    'Duplicate',
    'Delete'
  ]);
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  assert.equal(await page.locator('[data-arg="bread.recipe"]').count(), 0);
  await page.locator('#toast').getByRole('button', { name: 'Undo' }).click();
  assert.equal((await files(page)).constraints, before);
});

visit('project text is never markup, and a file asks for trust before it runs', async (page) => {
  const hostile = '<img src=x onerror="window.__hit=1">';
  const doc = {
    simulation: {
      schema_version: '2.2',
      meta: { title: hostile, description: hostile, domain: hostile },
      world: {
        objects: [
          {
            id: 'a',
            type: 'actor',
            name: hostile,
            emoji: hostile,
            properties: { role: hostile, state: hostile }
          }
        ],
        layout: { locations: [{ id: 'l', name: hostile, x: 0, y: 0, width: 4, depth: 3 }] }
      },
      process: {
        tasks: [
          {
            id: 't',
            name: hostile,
            description: hostile,
            actor_id: 'a',
            start: '08:00',
            duration: '30m',
            location: 'l'
          }
        ]
      }
    }
  };
  const chosen = page.waitForEvent('filechooser');
  await page.locator('[data-act=import]').first().click();
  await (
    await chosen
  ).setFiles({
    name: 'hostile.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc))
  });
  await page.waitForSelector('dialog[open], .dialog');
  assert.equal(await page.evaluate(() => WorkSpecStudio.studio.project?.files?.start), undefined);
  await page.locator('.dialog [type=submit]').click();
  await page.waitForSelector('#head .crumb.name');
  for (const screen of ['Model', 'Simulate', 'Assets']) {
    await go(page, screen);
    for (const tab of await page.locator('.bar [role=tab]').all()) {
      await tab.click();
      assert.equal(await page.locator('img[src="x"], [onerror]').count(), 0);
    }
  }
  assert.equal(await page.evaluate(() => window.__hit), undefined);
});

/* Where each name in the timeline is, against the one rule: in its bar, or directly after it on its lead. */
visit('the playhead is one whole line: a name fades where it crosses', async (page) => {
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
  for (const [time, crossed] of [
    [500, ['Clean equipment']],
    [465, ['Knead dough']],
    [437, ['Activate yeast', 'Mix dough', 'Prepare ingredients']],
    [620, []]
  ]) {
    await page.evaluate((time) => {
      const { studio, render } = window.WorkSpecStudio;
      studio.screen = 'simulate';
      studio.view.simulate = 'timeline';
      studio.time = time;
      render();
    }, time);
    const found = await page.evaluate(() => {
      const line = document.querySelector('.tl .head-line').getBoundingClientRect();
      const at = line.left + line.width / 2;
      return [...document.querySelectorAll('.tl .beside')].flatMap((name) => {
        const box = name.getBoundingClientRect();
        const over = at > box.left && at < box.right;
        const cut = name.hasAttribute('data-crossed') && parseFloat(name.style.getPropertyValue('--cut'));
        return over ? [{ text: name.textContent.trim(), off: Math.abs(box.left + cut - at) }] : [];
      });
    });
    assert.deepEqual(found.map((name) => name.text).sort(), crossed);
    for (const name of found) assert.ok(name.off < 1.5, `${name.text} fades ${name.off}px from the line`);
  }
});

/* Every name against the rule: whole in its bar, whole beside it, and cut short only when neither fits. */
const misplacedNames = () =>
  [...document.querySelectorAll('.tl-row.lane')].flatMap((lane) => {
    const track = lane.querySelector('.tl-track').getBoundingClientRect();
    const bars = [...lane.querySelectorAll('.task')].map((node) => {
      const name = node.querySelector('.paint > span:not(.fill) b') || node.querySelector('.beside b');
      return {
        node,
        name,
        bar: node.getBoundingClientRect(),
        box: name?.getBoundingClientRect(),
        beside: name?.closest('.beside'),
        cut: !name || name.scrollWidth > name.clientWidth + 1
      };
    });
    return bars.flatMap(({ node, name, bar, box, beside, cut }) => {
      const said = node.getAttribute('aria-label').split(', ')[0];
      const out = [];
      if (node.querySelectorAll('.beside b, .paint > span:not(.fill) b').length > 1)
        out.push(`${said}: named twice`);
      if (name && !beside && (box.left < bar.left - 1 || box.right > bar.right + 1))
        out.push(`${said}: leaves its bar`);
      if (beside) {
        const gap = beside.matches('.before') ? bar.left - box.right : box.left - bar.right;
        if (Math.abs(gap - 6) > 2) out.push(`${said}: ${gap} from its bar`);
      }
      const row = bars.filter((other) => other.node !== node && Math.abs(other.bar.top - bar.top) < 4);
      const taken = row.flatMap((other) => [other.bar, other.beside && other.box].filter(Boolean));
      if (beside && taken.some((r) => r.left < box.right - 0.5 && r.right > box.left + 0.5))
        out.push(`${said}: runs into another bar or name`);
      if (cut) {
        if (!node.dataset.tip.includes(said)) out.push(`${said}: cut, and not in the tip`);
        const need = (name?.scrollWidth ?? Infinity) + 14;
        const right = Math.min(track.right, ...taken.filter((r) => r.left >= bar.right).map((r) => r.left));
        const left = Math.max(track.left, ...taken.filter((r) => r.right <= bar.left).map((r) => r.right));
        if (right - bar.right > need || bar.left - left > need)
          out.push(`${said}: cut, with room for all of it beside its bar`);
        if (innerWidth >= 1280) out.push(`${said}: cut at ${innerWidth}`);
      }
      return out;
    });
  });
visit('a name in the timeline is whole, in its bar or beside it, whatever the width', async (page) => {
  for (const sample of ['restaurant_kitchen', 'steam_sterilisation', 'ecommerce_order']) {
    await page.evaluate((id) => WorkSpecStudio.run('open-sample', id), sample);
    await go(page, 'Simulate');
    await page.locator('.tl .task').first().waitFor();
    for (const width of [1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      /* Until the page is drawn at this width, the button still says what it said before. */
      await page.waitForFunction((w) => innerWidth === w, width);
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
      );
      const now = page.locator('.bar [data-act=moment]');
      /* Both ways round, so the widths are tried with the panel open and closed. */
      for (let turn = 0; turn < 2; turn++) {
        const open = (await now.getAttribute('aria-pressed')) === 'true';
        await now.click();
        await page.waitForSelector(`.bar [data-act=moment][aria-pressed=${!open}]`);
        assert.equal(await page.locator('#side.moment').isVisible(), !open);
        assert.deepEqual(await page.evaluate(misplacedNames), [], `${sample} at ${width}`);
      }
    }
  }
});

visit('the last change names every object and property whole, and each object once', async (page) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'steam_sterilisation'));
  await go(page, 'Simulate');
  await page.evaluate(() => WorkSpecStudio.run('go-time', '555'));
  const side = page.locator('#side');
  assert.equal((await side.boundingBox()).width, 360);
  const last = side.locator('[data-key="moment-changes"]');
  const cycle = last.locator('.caused').filter({ hasText: 'Run pre-vacuum cycle finished' });
  assert.deepEqual(
    (await cycle.locator('.changed').allInnerTexts()).map((text) => text.replace(/\s+/g, ' ').trim()),
    [
      'Pre-vacuum Steam Steriliser State running to cooling Mechanical result running to pass',
      'Packaged Implant Trays State loaded to depleted'
    ]
  );
  const before = await last.locator('.was').count();
  await last.getByRole('button', { name: /^Show \d+ more$/ }).click();
  assert.ok((await last.locator('.was').count()) > before);
  const cut = await side.evaluate((panel) =>
    [...panel.querySelectorAll('.person > span, .changed *')]
      .filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow === 'ellipsis')
      .map((e) => e.textContent)
  );
  assert.deepEqual(cut, []);
  await page.setViewportSize({ width: 2560, height: 1440 });
  await page.waitForFunction(() => document.querySelector('#side').offsetWidth === 420);
});

visit('a larger window shows more, not the same things larger', async (page) => {
  const wide = (selector) =>
    page.evaluate((s) => document.querySelector(s).getBoundingClientRect().width, selector);
  await page.setViewportSize({ width: 1440, height: 900 });
  const narrow = await wide('.proj td[colspan]');
  await page.setViewportSize({ width: 2560, height: 1440 });
  await page.waitForFunction((was) => {
    const about = document.querySelector('.proj td[colspan]');
    return about.getBoundingClientRect().width > was * 1.5;
  }, narrow);

  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'steam_sterilisation'));
  const shares = await page.evaluate(() =>
    [...document.querySelectorAll('.tasks th')].map((th) => [
      th.innerText.trim(),
      th.getBoundingClientRect().width
    ])
  );
  const run = shares.find(([text]) => /10:35/.test(text));
  assert.ok(
    shares.every(([, width]) => width <= run[1]),
    `the run is the widest column: ${JSON.stringify(shares)}`
  );

  await page.evaluate(() => WorkSpecStudio.run('view-model', 'physical'));
  await page.locator('.thing-in .st').first().waitFor();
  const zoom = parseInt(await page.locator('.zoom').innerText(), 10);
  assert.ok(zoom <= 200, `the plan fits itself at ${zoom}%`);
  /* A thing is silent only where its name and its value have no room side by side. Words are wider on some
     systems than on others, so the room is measured here: 44px is the mark, the gaps and the padding. */
  const silent = await page.evaluate(() => {
    const wide = (text, like) => {
      const ruler = document.body.appendChild(document.createElement('span'));
      const { fontFamily, fontSize, fontWeight, letterSpacing } = getComputedStyle(like);
      Object.assign(ruler.style, { position: 'fixed', visibility: 'hidden', whiteSpace: 'pre' });
      Object.assign(ruler.style, { fontFamily, fontSize, fontWeight, letterSpacing });
      ruler.textContent = text;
      const width = ruler.getBoundingClientRect().width;
      ruler.remove();
      return width;
    };
    return [...document.querySelectorAll('.thing-in')]
      .filter((thing) => /, ./.test(thing.ariaLabel) && !thing.querySelector('.st'))
      .filter((thing) => {
        const name = thing.querySelector('.cut')?.firstChild?.textContent;
        if (!name) return true;
        const value = thing.ariaLabel.slice(name.length + 2);
        const need = wide(name, thing.querySelector('.cut')) + wide(value, thing) + 44;
        return need + 4 <= thing.getBoundingClientRect().width;
      })
      .map((thing) => `${thing.ariaLabel} in ${thing.style.width}`);
  });
  assert.deepEqual(silent, [], 'every thing with room for its value shows it');
  const said = await page.locator('.thing-in .st').count();
  assert.ok(said >= (await page.locator('.thing-in').count()) - 2, `only ${said} things show a value`);

  await page.evaluate(() => {
    const { files } = WorkSpecStudio.studio.project;
    files.constraints = `module.exports = {
      'hot.enough': () => ({
        time: 560, objects: ['steam_steriliser'], property: 'chamber_temperature_c',
        observed: 100, expected: { min: 132 }
      })
    };`;
    WorkSpecStudio.recompute();
    WorkSpecStudio.render();
  });
  await page.locator('#head .health').click();
  await page.locator('.evidence').waitFor();
  const [facts, chart] = await page.evaluate(() =>
    ['.pdet h2', '.evidence'].map((s) => document.querySelector(s).getBoundingClientRect().toJSON())
  );
  assert.ok(chart.left >= facts.right, 'the values stand beside the facts');
});

visit('every change and every broken rule names the task, or the Generator, that caused it', async (page) => {
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
  await go(page, 'Simulate');
  await page.evaluate(() => WorkSpecStudio.run('go-time', '440'));
  const side = page.locator('#side');
  await side.locator('[data-key="moment-changes"]').getByText('Mix dough finished').waitFor();
  await page.evaluate(() => WorkSpecStudio.run('select-object', 'flour'));
  await side.getByText('since 07:15').getByText('Mix dough finished').waitFor();
  await side.getByText('History', { exact: true }).click();
  assert.match(
    (await side.locator('.event').innerText()).replace(/\s+/g, ' '),
    /^Quantity 07:15 50 to 47 kg Mix dough finished$/
  );
  await side.locator('.event .cause').click();
  assert.match(await side.locator('h2').innerText(), /Mix dough/);

  await page.evaluate(() => {
    WorkSpecStudio.studio.project.files.constraints = `module.exports = {
      'flour.low': (ctx) => {
        for (const time of ctx.times()) {
          const value = ctx.getAt(time, 'flour', 'quantity');
          if (value === undefined || value >= 49) continue;
          return { time, objects: ['flour'], property: 'quantity', observed: value, expected: { min: 49 } };
        }
        return null;
      }
    };`;
    WorkSpecStudio.recompute();
    WorkSpecStudio.render();
  });
  await page.locator('#head .health').click();
  /* The chart of the value shows the limit that the rule reports, and the moment it was passed. */
  assert.equal(await page.locator('.evidence .limit').last().innerText(), 'at least 49 kg');
  assert.equal(await page.locator('.evidence .ticks b').innerText(), 'Broke at 07:15');
  assert.equal(
    (await page.locator('.account').innerText()).replace(/\s+/g, ' '),
    'Flour quantity was 50 kg, then fell to 47 kg at 07:15. The rule allows at least 49 kg, so it was 2 kg too low. It stayed that way to the end of the run.'
  );
  const [line, chart] = [
    await page.locator('.evidence b.limit').boundingBox(),
    await page.locator('.evidence .chart').boundingBox()
  ];
  assert.ok(line.y > chart.y && line.y < chart.y + chart.height && chart.height >= 88);
  await page
    .locator('.pdet')
    .getByText('Caused by')
    .getByRole('button', { name: 'Mix dough finished' })
    .click();
  assert.match(await side.locator('h2').innerText(), /Mix dough/);

  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'steam_sterilisation'));
  await page.evaluate(() => {
    const { model } = WorkSpecStudio.studio;
    const made = model.events.find(({ object, property, time }) =>
      model.causesOf(object, property, time).some((cause) => cause.source === 'generator')
    );
    WorkSpecStudio.run('select-object', made.object);
    WorkSpecStudio.studio.inspect = 'log';
    WorkSpecStudio.render();
  });
  await side.locator('.event').getByText('The Generator').first().click();
  await page.waitForFunction(() => WorkSpecStudio.studio.file === 'generator');
});

/* A small project to break: Packer packs twice, Bo bakes after that, and a restock waits for the baking. */
const PACKING = {
  simulation: {
    schema_version: '2.2',
    meta: { title: 'Packing', description: 'Packs kits.', domain: 'Test' },
    config: { currency: 'USD' },
    world: {
      layout: { locations: [{ id: 'bench', name: 'Packing bench' }] },
      objects: [
        {
          id: 'packer',
          type: 'actor',
          name: 'Packer',
          location: 'bench',
          properties: { state: 'available' }
        },
        { id: 'bo', type: 'actor', name: 'Bo', location: 'bench', properties: { state: 'available' } },
        { id: 'parts', type: 'resource', name: 'Parts', location: 'bench', properties: { quantity: 2 } },
        {
          id: 'flour',
          type: 'resource',
          name: 'Flour',
          location: 'bench',
          properties: { quantity: 50, unit: 'kg' }
        },
        {
          id: 'oven',
          type: 'equipment',
          name: 'Oven',
          location: 'bench',
          properties: { state: 'clean', temperature_c: 20 }
        }
      ]
    },
    process: {
      tasks: [
        { id: 'pack_1', name: 'Pack kit 1', actor_id: 'packer', start: '09:00', duration: '10m' },
        {
          id: 'pack_2',
          name: 'Pack kit 2',
          actor_id: 'packer',
          depends_on: ['pack_1'],
          duration: '20m'
        },
        { id: 'bake', name: 'Bake', actor_id: 'bo', depends_on: ['pack_2'], duration: '90m' },
        { id: 'restock', name: 'Restock', actor_id: 'bo', depends_on: ['bake'], duration: '15m' }
      ]
    }
  }
};
const PACKING_CHANGES = `
WorkSpec.task('pack_1').onComplete(() => { change('parts', 'quantity', -3); change('flour', 'quantity', -3); });
WorkSpec.task('pack_2').onComplete(() => { set('oven', 'state', 'faulty'); change('oven', 'temperature_c', 160); });
WorkSpec.task('bake').onComplete(() => { set('oven', 'state', 'dirty'); change('oven', 'temperature_c', -120); });
WorkSpec.task('restock').onComplete(() => { change('parts', 'quantity', 10); });
`;
const packing = async (page, constraints = '') => {
  if (!(await page.evaluate(() => Boolean(WorkSpecStudio.studio.project))))
    await emptyProject(page, 'Packing');
  await page.evaluate(
    (files) => {
      const { studio } = WorkSpecStudio;
      Object.assign(studio.project.files, files);
      Object.assign(studio, { selection: null, problemKey: null, time: 540 });
      WorkSpecStudio.recompute();
      WorkSpecStudio.render();
    },
    { start: JSON.stringify(PACKING, null, 2), changes: PACKING_CHANGES, generator: '', constraints }
  );
};
const plainText = async (locator) => (await locator.innerText()).replace(/\s+/g, ' ').trim();
const fileTask = async (page, id) =>
  JSON.parse((await files(page)).start).simulation.process.tasks.find((task) => task.id === id);
const problemsNow = (page) =>
  page.evaluate(() => WorkSpecStudio.studio.model.problems.map((one) => one.metric_id));

visit('what an object is now stands right beside its name, as strong as the name', async (page) => {
  await packing(page);
  await page.evaluate(() => WorkSpecStudio.run('view-model', 'objects'));
  const row = (id) => page.locator(`.things tr[data-key=${id}]`);
  assert.match(await plainText(page.locator('.things thead')), /^Object At 09:00/);
  assert.equal(await plainText(row('flour').locator('.is-now')), '50 kg');
  assert.equal(await plainText(row('parts').locator('.is-now')), '2');
  assert.equal(await plainText(row('oven').locator('.is-now')), 'clean');
  for (const width of [1024, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    const [gap, name, now] = await row('flour').evaluate((tr) => {
      const [words, amount] = ['.rowlink .cut', '.is-now .amount'].map((s) => tr.querySelector(s));
      const range = document.createRange();
      range.selectNodeContents(words);
      const look = (node) => [getComputedStyle(node).fontSize, getComputedStyle(node).color].join();
      return [
        amount.getBoundingClientRect().left - range.getBoundingClientRect().right,
        look(words),
        look(amount)
      ];
    });
    assert.ok(gap > 0 && gap < 160, `${gap}px between the name and the amount at ${width}px`);
    assert.equal(now, name, 'the amount is as large and as dark as the name');
  }
  await page.evaluate(() => WorkSpecStudio.run('go-time', '550'));
  assert.equal(await plainText(row('flour').locator('.is-now')), '47 kg');
  /* The list of a location says the same. */
  await page.evaluate(() => WorkSpecStudio.run('select-location', 'bench'));
  assert.equal(await plainText(page.locator('#side [data-arg=flour] .t')), '47 kg');
});

visit('no heading in a panel repeats the tab or the title above it', async (page) => {
  await packing(page);
  const side = page.locator('#side');
  const headings = () =>
    side.evaluate((node) => ({
      above: [
        ...node.querySelectorAll('h2, .side-tabs [aria-pressed=true], .side-tabs [aria-checked=true]')
      ].map((one) => one.textContent.trim().toLowerCase()),
      heads: [...node.querySelectorAll('h3')].map((one) => one.textContent.trim().toLowerCase())
    }));
  for (const [command, id] of [
    ['select-object', 'parts'],
    ['select-object', 'packer'],
    ['select-task', 'bake'],
    ['select-location', 'bench']
  ])
    for (const tab of ['now', 'start', 'log']) {
      await page.evaluate(
        ([c, i, t]) => {
          WorkSpecStudio.run(c, i);
          WorkSpecStudio.run('inspect', t);
        },
        [command, id, tab]
      );
      const { above, heads } = await headings();
      for (const head of heads) {
        assert.ok(!above.includes(head), `“${head}” is above itself for ${id}`);
        assert.ok(!/when the run starts|^starting state/.test(head), `“${head}” for ${id}`);
      }
    }
  await page.evaluate(() => {
    WorkSpecStudio.run('select-object', 'parts');
    WorkSpecStudio.run('inspect', 'start');
  });
  /* Add belongs to the list of properties, on its heading. */
  const heading = side.locator('.sec').filter({ has: page.locator('h3', { hasText: 'Properties' }) });
  await heading.getByRole('button', { name: 'Add' }).first().click();
  await page.locator('.dialog').waitFor();
});

visit('an ID follows each letter of a new name, and one undo takes the whole rename back', async (page) => {
  await packing(page);
  await page.evaluate(() => WorkSpecStudio.run('add-object'));
  const [name, id] = ['name', 'own-id'].map((one) => page.locator(`.dialog [name=${one}]`));
  for (const [letters, wanted] of [
    ['P', 'p'],
    ['arts', 'parts_2'],
    [' b', 'parts_b'],
    ['ox', 'parts_box']
  ]) {
    await name.pressSequentially(letters);
    assert.equal(await id.inputValue(), wanted);
  }
  await id.fill('crate');
  await name.pressSequentially(' 2');
  assert.equal(await id.inputValue(), 'crate', 'an ID that a person typed stays');
  await id.fill('parts');
  await page.locator('.dialog [name=type][value=product]').check({ force: true });
  await page.locator('.dialog [type=submit]').click();
  await page.locator('.dialog').getByText('already has the ID parts').waitFor();
  await id.fill('crate');
  await page.locator('.dialog [type=submit]').click();
  await page.waitForFunction(() => WorkSpecStudio.studio.selection?.id === 'crate');

  /* In the panel. The new thing got its name with its own ID, so that ID stays. */
  const side = page.locator('#side');
  const field = (set) => side.locator(`[data-set=${set}]`).first();
  await field('name').fill('Carton');
  assert.equal(await field('id').inputValue(), 'crate');
  await field('name').press('Tab');
  assert.equal((await objectNow(page, 'crate')).name, 'Carton');

  /* While Changes names a task, its ID is in use. */
  await page.evaluate(() => WorkSpecStudio.run('select-task', 'restock'));
  await field('name').fill('Restock all');
  assert.equal(await field('id').inputValue(), 'restock');
  await field('name').fill('Restock');
  await field('name').press('Tab');
  await page.evaluate(() => {
    WorkSpecStudio.studio.project.files.changes = '';
    WorkSpecStudio.recompute();
    WorkSpecStudio.render();
  });
  const before = (await files(page)).start;
  await field('name').click();
  await field('name').press('End');
  for (const letter of ' all') {
    await page.keyboard.type(letter);
    assert.equal(
      await page.evaluate(() => document.activeElement.dataset.set),
      'name',
      'the name keeps focus'
    );
  }
  assert.equal(await field('id').inputValue(), 'restock_all');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('x');
  assert.equal(await field('name').inputValue(), 'Restock alxl', 'the caret stays where it was');
  assert.equal(await field('id').inputValue(), 'restock_alxl');
  assert.equal((await files(page)).start, before, 'typing alone changes no file');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => WorkSpecStudio.studio.selection?.id === 'restock_alxl');
  await page.evaluate(() => WorkSpecStudio.run('undo'));
  assert.equal((await files(page)).start, before, 'one undo takes back the name and the ID');
  assert.equal(await page.evaluate(() => WorkSpecStudio.studio.selection?.id), 'restock');

  /* Restock waits for Bake, so that ID is in use too. */
  await page.evaluate(() => WorkSpecStudio.run('select-task', 'bake'));
  await field('name').fill('Bake slowly');
  assert.equal(await field('id').inputValue(), 'bake');
  await field('name').press('Tab');
  assert.equal((await fileTask(page, 'bake')).name, 'Bake slowly');
});
const objectNow = async (page, id) =>
  JSON.parse((await files(page)).start).simulation.world.objects.find((object) => object.id === id);

visit('a length can be read and typed in seconds, minutes or hours', async (page) => {
  await packing(page);
  const side = page.locator('#side');
  const unit = side.locator('[data-arg=duration][data-set=length-unit]');
  const box = side.locator('input[data-set=duration]');
  const length = async (id) => (await fileTask(page, id)).duration;
  await page.evaluate(() => WorkSpecStudio.run('select-task', 'bake'));
  assert.deepEqual([await box.inputValue(), await unit.inputValue()], ['90', 'minutes']);
  /* Another unit is the same length, so nothing is written. */
  const before = (await files(page)).start;
  await unit.selectOption('hours');
  assert.equal(await box.inputValue(), '1.5');
  await unit.selectOption('seconds');
  assert.equal(await box.inputValue(), '5400');
  assert.equal((await files(page)).start, before);
  await unit.selectOption('hours');
  await box.fill('2');
  await box.press('Enter');
  assert.equal(await length('bake'), '2h');
  assert.deepEqual([await box.inputValue(), await unit.inputValue()], ['2', 'hours']);
  /* The keyboard reaches it: the list is the next stop after the number. */
  await box.focus();
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.set), 'length-unit');
  await unit.selectOption('seconds');
  await box.fill('90');
  await box.press('Enter');
  assert.equal(await length('bake'), '90s');
  assert.equal(await page.evaluate(() => WorkSpecStudio.studio.model.taskById.get('bake').end - 570), 1.5);

  await page.evaluate(() => WorkSpecStudio.run('add-task'));
  const dialog = page.locator('.dialog');
  await dialog.locator('[name=name]').fill('Clean up');
  await dialog.locator('.unit select').selectOption('hours');
  await dialog.locator('[name=duration]').fill('3');
  await dialog.locator('[type=submit]').click();
  await page.waitForFunction(() => WorkSpecStudio.studio.model.taskById.has('clean_up'));
  assert.equal(await length('clean_up'), '3h');
  const problems = await problemsNow(page);
  assert.ok(!problems.some((id) => /duration/.test(id)), problems.join());
});

const each = (object, property, holds, expected) => `WorkSpec.constraint('a rule', (ctx) => {
  for (const time of ctx.times()) {
    const value = ctx.getAt(time, '${object}', '${property}');
    if (${holds}) continue;
    return { time, objects: ['${object}'], property: '${property}', observed: value, expected: ${expected} };
  }
  return null;
});`;
const atEnd = (object, property, wanted) => `WorkSpec.constraint('a rule', (ctx) => {
  const value = ctx.get('${object}', '${property}');
  if (value === ${wanted}) return null;
  return { objects: ['${object}'], property: '${property}', observed: value, expected: ${wanted} };
});`;
visit('each kind of broken rule says what happened, with its numbers, and draws it', async (page) => {
  /* The rule, what the sentence says, the label of what the rule allows, and the label of the moment. */
  const rules = [
    [
      each('parts', 'quantity', 'value >= 0', '{ min: 0 }'),
      'Parts quantity was 2, then fell to -1 at 09:10. The rule allows at least 0, so it was 1 too low. It was at least 0 again at 11:15.',
      'at least 0',
      'Broke at 09:10'
    ],
    [
      each('oven', 'temperature_c', 'value <= 100', '{ max: 100 }'),
      'Oven temperature was 20 °C, then rose to 180 °C at 09:30. The rule allows at most 100 °C, so it was 80 °C too high. It was at most 100 °C again at 11:00.',
      'at most 100 °C',
      'Broke at 09:30'
    ],
    [
      each('oven', 'temperature_c', 'value >= 10 && value <= 90', '{ min: 10, max: 90 }'),
      'Oven temperature was 20 °C, then rose to 180 °C at 09:30. The rule allows 10 to 90 °C, so it was 90 °C too high. It was in that range again at 11:00.',
      'at least 10 °C',
      'Broke at 09:30'
    ],
    [
      each('oven', 'state', "value !== 'faulty'", "{ not: 'faulty' }"),
      'Oven was clean, then became faulty at 09:30. The rule never allows faulty. It stayed that way until 11:00.',
      'never faulty',
      'Broke at 09:30'
    ],
    [
      atEnd('oven', 'state', "'clean'"),
      'Oven was dirty when the run ended at 11:15. The rule needs clean.',
      'must be clean',
      'The run ended at 11:15'
    ],
    [
      atEnd('parts', 'quantity', '12'),
      'Parts quantity was 9 when the run ended at 11:15. The rule needs exactly 12, so it was 3 too low.',
      'exactly 12',
      'The run ended at 11:15'
    ]
  ];
  for (const [rule, sentence, limit, moment] of rules) {
    await packing(page, rule);
    await go(page, 'Simulate');
    await page.evaluate(() => WorkSpecStudio.run('view-simulate', 'problems'));
    assert.equal(await plainText(page.locator('.account')), sentence);
    assert.equal(await plainText(page.locator('.evidence .ticks b')), moment);
    const labels = page.locator('.evidence .chart b.limit, .evidence small b');
    assert.equal(await plainText(labels.first()), limit);
    assert.ok(await page.locator('.evidence .bad').count(), `${limit}: what broke it is marked`);
    /* The chart is about the rule, so the playhead has no place in it. */
    assert.equal(await page.locator('.evidence .head-line').count(), 0);
  }
  /* A rule about a total has no single line to mark. The sentence still says what the rule found. */
  await packing(
    page,
    `WorkSpec.constraint('stock', (ctx) => {
      for (const time of ctx.times()) {
        const value = ctx.getAt(time, 'parts', 'quantity') + ctx.getAt(time, 'flour', 'quantity');
        if (value < 50) return { time, objects: ['parts', 'flour'], property: 'quantity', observed: value, expected: { min: 50 } };
      }
      return null;
    });`
  );
  assert.match(
    await plainText(page.locator('.account')),
    /^The rule found 46 at 09:10\. It allows at least 50, so that is 4 too low\.$/
  );
  assert.equal(await page.locator('.evidence .value').count(), 2);
});

visit('a dragged task lands where it is dropped, and what that breaks is a Problem', async (page) => {
  await packing(page);
  await go(page, 'Simulate');
  await page.evaluate(() => WorkSpecStudio.run('view-simulate', 'timeline'));
  const bar = (id) => page.locator(`.tl [data-bar=${id}]`);
  const at = (id) =>
    page.evaluate((one) => {
      const { start, performerId } = WorkSpecStudio.studio.model.taskById.get(one);
      return [start, performerId];
    }, id);
  /* Takes a bar by its left end to a time in a lane. Returns the note under it before it is let go. */
  const drag = async (id, time, lane) => {
    /* The panel beside the timeline can open or close with the last edit, and the bars move a frame later. */
    await page.evaluate(
      () =>
        new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 50))))
    );
    const from = await bar(id).boundingBox();
    const x = await page.evaluate(
      ([one, wanted]) => {
        const track = document.querySelector(`.tl [data-bar=${one}]`).closest('.tl-clip');
        const [a, b] = track.dataset.axis.split(',').map(Number);
        const gutter =
          parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gutter')) *
          parseFloat(getComputedStyle(document.documentElement).fontSize);
        const { start } = WorkSpecStudio.studio.model.taskById.get(one);
        return ((wanted - start) / (b - a)) * (track.clientWidth - gutter);
      },
      [id, time]
    );
    const to = await page.locator(`.lane[data-lane=${lane}]`).boundingBox();
    await page.mouse.move(from.x + 12, from.y + 10);
    await page.mouse.down();
    await page.mouse.move(from.x + 12 + x / 2, from.y + 10, { steps: 3 });
    await page.mouse.move(from.x + 12 + x, to.y + to.height / 2, { steps: 4 });
    const note = await plainText(bar(id).locator('.dim'));
    await page.mouse.up();
    return note;
  };
  assert.deepEqual(await problemsNow(page), []);

  /* On another performer, who is busy then. */
  assert.match(await drag('bake', 545, 'packer'), /^09:05, Packer, before “Pack kit 2” finishes$/);
  assert.deepEqual(await at('bake'), [545, 'packer']);
  assert.equal((await fileTask(page, 'bake')).start, '09:05');
  let problems = await problemsNow(page);
  assert.ok(problems.includes('temporal.scheduling.dependency_violation'), problems.join());
  assert.match(await page.locator('#head .health').innerText(), /[1-9]/);

  /* Back to the moment when what it waits for has finished: no time of its own. */
  await page.keyboard.press('ControlOrMeta+z');
  assert.deepEqual(await at('bake'), [570, 'bo']);
  await drag('bake', 600, 'bo');
  assert.equal((await fileTask(page, 'bake')).start, '10:00');
  assert.match(await drag('bake', 570, 'bo'), /^As soon as it can, 09:30/);
  assert.equal('start' in (await fileTask(page, 'bake')), false);

  /* Onto a busy time of the same person. */
  await page.evaluate(() => {
    const { files } = WorkSpecStudio.studio.project;
    const doc = JSON.parse(files.start);
    const task = doc.simulation.process.tasks.find((one) => one.id === 'restock');
    delete task.depends_on;
    task.start = '11:00';
    files.start = JSON.stringify(doc, null, 2);
    WorkSpecStudio.recompute();
    WorkSpecStudio.render();
  });
  assert.deepEqual(await problemsNow(page), []);
  assert.match(await drag('restock', 600, 'bo'), /^10:00, at the same time as “Bake”$/);
  assert.equal((await fileTask(page, 'restock')).start, '10:00');
  problems = await problemsNow(page);
  assert.ok(problems.includes('reservation.exclusive.conflict'), problems.join());

  /* The panel names the way back. */
  await packing(page);
  await drag('bake', 550, 'bo');
  assert.deepEqual(await at('bake'), [550, 'bo']);
  await page.locator('#side').getByRole('button', { name: 'As soon as it can' }).click();
  assert.equal('start' in (await fileTask(page, 'bake')), false);

  /* The keyboard goes just as far. */
  await bar('bake').focus();
  await page.keyboard.press('Alt+ArrowLeft');
  assert.deepEqual(await at('bake'), [565, 'bo']);
  assert.ok((await problemsNow(page)).includes('temporal.scheduling.dependency_violation'));
});

visit('every actor has a lane, and idle equipment can be given a dragged task', async (page) => {
  await emptyProject(page, 'Lanes');
  await page.evaluate(() => {
    const { studio, recompute, render } = WorkSpecStudio;
    const doc = JSON.parse(studio.project.files.start);
    const thing = (id, type, name) => ({ id, type, name, properties: { state: 'idle', role: 'baker' } });
    doc.simulation.world.objects = [
      thing('ann', 'actor', 'Ann'),
      thing('bo', 'actor', 'Bo'),
      thing('oven', 'equipment', 'Oven')
    ];
    const task = (id, actor_id, start) => ({ id, name: id, actor_id, start, duration: '30m' });
    doc.simulation.process.tasks = [task('mix', 'ann', '08:00'), task('bake', 'bo', '09:00')];
    studio.project.files.start = JSON.stringify(doc, null, 2);
    recompute();
    render();
  });
  await go(page, 'Simulate');
  const lanes = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.lane')].map((lane) => [
        lane.dataset.lane,
        [...lane.querySelectorAll('.task')].map((bar) => bar.dataset.bar).join()
      ])
    );
  const colour = () => page.locator('.lane[data-lane=bo] .tl-label > :first-child').getAttribute('class');
  const before = await colour();
  const drag = async (task, lane) => {
    const bar = await page.locator(`.tl [data-bar=${task}]`).boundingBox();
    await page.mouse.move(bar.x + 8, bar.y + 10);
    await page.mouse.down();
    await page.mouse.move(bar.x + 9, bar.y + 18, { steps: 3 });
    const to = await page.locator(`[data-lane=${lane}]`).boundingBox();
    await page.mouse.move(Math.min(Math.max(bar.x + 8, to.x + 8), to.x + to.width - 8), to.y + 10, {
      steps: 4
    });
    await page.mouse.up();
  };
  await drag('bake', 'ann');
  await page.waitForFunction(() => WorkSpecStudio.studio.model.taskById.get('bake').performerId === 'ann');
  assert.deepEqual(await lanes(), [
    ['ann', 'mix,bake'],
    ['bo', '']
  ]);
  assert.equal(await colour(), before, 'an idle actor keeps the same colour');
  const tall = (id) => page.locator(`.lane[data-lane=${id}]`).evaluate((lane) => lane.offsetHeight);
  assert.equal(await tall('bo'), await tall('ann'), 'an idle lane is as tall as any other');
  await drag('bake', 'bo');
  await page.waitForFunction(() => WorkSpecStudio.studio.model.taskById.get('bake').performerId === 'bo');
  assert.equal(await page.locator('.shelf').count(), 0);
  await drag('bake', 'oven');
  await page.waitForFunction(() => WorkSpecStudio.studio.model.taskById.get('bake').performerId === 'oven');
  assert.deepEqual(
    (await lanes()).map(([id]) => id),
    ['ann', 'oven', 'bo']
  );
  await page.keyboard.press('ControlOrMeta+z');
  assert.deepEqual(await lanes(), [
    ['ann', 'mix'],
    ['bo', 'bake']
  ]);
});

visit('a project of several days: tasks are grouped, found and chosen by day', async (page) => {
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'coffee-shop-multiperiod'));
  await page.evaluate(() => WorkSpecStudio.run('view-model', 'process'));
  const first = page.locator('.table.tasks tbody').first();
  assert.match(await first.locator('.group th').textContent(), /^\s*Day 1\s+9 tasks/);
  assert.match(await first.locator('tr').nth(1).textContent(), /06:00 to 06:30/);
  await page.locator('.bar [data-live=find]').fill('day 9 alice');
  assert.equal(await page.locator('.table.tasks tbody').count(), 1);
  const performers = await page
    .locator('.table.tasks tbody tr:not(.group) td:nth-child(2)')
    .allTextContents();
  assert.ok(performers.length > 2 && performers.every((text) => text.includes('Alice')));

  /* A new task says its day, and takes the one that was searched for. */
  const add = page.locator('.bar [data-act=add-task]');
  const save = page.locator('.dialog [type=submit]');
  await add.click();
  await page.locator('.dialog [name=name]').fill('Count the till');
  await page.locator('.dialog [name=starts]').selectOption('at');
  assert.equal(await page.locator('.dialog [name=day]').inputValue(), '9');
  await page.locator('.dialog [name=day]').fill('0');
  await page.locator('.dialog [name=at]').fill('13:00');
  await save.click();
  assert.match(await page.locator('.dialog .error').textContent(), /count from 1/);
  await page.locator('.dialog [name=day]').fill('8');
  await save.click();
  const found = (id) =>
    page.evaluate((x) => {
      const { start, raw } = WorkSpecStudio.studio.model.taskById.get(x);
      return { start, waits: raw.depends_on };
    }, id);
  assert.equal((await found('count_the_till')).start, 7 * 1440 + 780);

  /* One list to search, wherever a task is chosen. */
  await page.locator('.bar [data-live=find]').fill('');
  await add.click();
  await page.locator('.dialog [name=name]').fill('Take the money away');
  await page.locator('.dialog [data-act=choose-task]').click();
  assert.match(await page.locator('.finder [aria-selected=true]').textContent(), /Count the till/);
  await page.keyboard.type('close day 9');
  assert.equal(await page.locator('.finder [role=option]').count(), 1);
  await page.keyboard.press('Enter');
  assert.match(await page.locator('.dialog .chosen-task').textContent(), /Close shop\s*Day 9, 12:05/);
  await save.click();
  assert.deepEqual((await found('take_the_money_away')).waits, ['day_9_close_shop']);
  assert.match(await page.locator('#side .token').first().textContent(), /Close shop\s*Day 9/);
  await page.locator('#side [data-act=link]').click();
  const box = await page.locator('.finder').boundingBox();
  const { height } = page.viewportSize() || { height: 900 };
  assert.ok(box.y >= 0 && box.y + box.height <= height, 'the list fits the window');
  await page.locator('.finder input').fill('bob day 9 07:00');
  await page.locator('.finder [role=option]').click();
  assert.deepEqual((await found('take_the_money_away')).waits, ['day_9_close_shop', 'day_9_bob_arrives']);

  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('.palette input').fill('day 13');
  assert.ok((await page.locator('#found [role=option]', { hasText: 'Day 13' }).count()) > 1);
  await page.keyboard.press('Escape');
});

/* The tutorial, as a person does it. Nothing here may use “Do it for me”, or anything else of the
   tutorial's own, to finish a step. */
const tutorial = (page) => {
  const bar = page.locator('.lesson');
  const side = page.locator('#side');
  const dialog = page.locator('.dialog');
  const now = () =>
    page.evaluate(() => {
      const { studio } = WorkSpecStudio;
      const { screen, view, selection, inspect, sidePanel, file, panes, time, project } = studio;
      return JSON.parse(
        JSON.stringify({
          screen,
          view,
          selection,
          inspect,
          sidePanel,
          file,
          panes,
          time,
          files: project.files
        })
      );
    });
  return {
    bar,
    side,
    dialog,
    now,
    screen: (name) => page.locator('#head nav').getByText(name, { exact: true }).click(),
    view: (name) => page.locator('.bar .tab', { hasText: name }).click(),
    save: () => dialog.locator('[type=submit]').click(),
    async set(name, value) {
      const field = side.locator(name);
      await field.fill(value);
      await field.press('Enter');
    },
    at: (number) =>
      page.waitForFunction(
        (wanted) =>
          document.querySelector('.lesson .at')?.textContent.includes(wanted) &&
          !document.querySelector('.lesson .met'),
        number > 16 ? 'All steps done' : `Step ${number} of 16`,
        { timeout: 15000 }
      ),
    /* The step says what was done, and the next one comes with no help and moves nothing. */
    async done(number, words) {
      await bar.locator('.told.met').waitFor();
      assert.match(await bar.locator('.told').textContent(), words);
      const before = await now();
      await this.at(number + 1);
      assert.deepEqual(await now(), before, `step ${number + 1} changed something when it began`);
    },
    async near(words) {
      await bar.locator('.told.miss').waitFor();
      assert.match(await bar.locator('.told').textContent(), words);
      assert.equal(await bar.locator('.met').count(), 0);
    },
    /* The marker is around this control, and takes no clicks from it. */
    async points(selector) {
      await page.waitForFunction((wanted) => {
        const mark = document.querySelector('#guide')?.getBoundingClientRect();
        const control = document.querySelector(wanted)?.getBoundingClientRect();
        if (!mark?.width || !control?.width) return false;
        const off = (side) => Math.abs(mark[side] - control[side]);
        return ['left', 'right', 'top', 'bottom'].every((side) => off(side) < 9);
      }, selector);
    }
  };
};
const QUANTITY = '[data-set=prop][data-arg=quantity]';

visit(
  'a person can do the whole tutorial, and each step moves on by itself',
  async (page) => {
    await page.locator('.home [data-act=tutorial]').click();
    const t = tutorial(page);
    const { side, dialog } = t;
    await t.at(1);
    assert.equal(await t.bar.getByText('Next', { exact: true }).count(), 0);
    await t.view('Objects');
    await t.done(1, /./);

    await page.locator('.table [data-arg=boxes]').click();
    await side.locator('[data-act=inspect][data-arg=start]').click();
    await t.set(QUANTITY, '3');
    await t.done(2, /3 empty boxes/);

    await t.view('Physical');
    await page.locator('.bar [data-act=add-location]').click();
    /* The plan fits itself to its room after it is drawn, so wait until the bench stays where it is. */
    const benchRoom = page.locator('.floor .room[data-arg=bench]');
    let bench = await benchRoom.boundingBox();
    for (let same = 0; same < 3;) {
      await page.evaluate(
        () => new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next)))
      );
      const now = await benchRoom.boundingBox();
      same = now.x === bench.x && now.width === bench.width && now.y === bench.y ? same + 1 : 0;
      bench = now;
    }
    await page.mouse.move(bench.x + bench.width + 30, bench.y);
    await page.mouse.down();
    await page.mouse.move(bench.x + bench.width + 200, bench.y + bench.height, { steps: 6 });
    await page.mouse.up();
    await side.locator('[data-set=name]:focus').waitFor();
    await page.keyboard.type('Shelf');
    await page.keyboard.press('Enter');
    await t.done(3, /shelf/);

    await page.locator('.bar [data-act=add-object]').click();
    await dialog.locator('[name=name]').fill('Kits');
    await dialog.locator('label', { hasText: 'Product' }).click();
    await t.save();
    await t.done(4, /./);

    /* What a later step needs can be undone. The bar says so, and says what brings it back. */
    await page.locator('#head [data-act=undo]').click();
    await t.near(/Kits is gone\. Select Redo/);
    await t.points('#head [data-act=redo]');
    await page.locator('#head [data-act=redo]').click();
    await t.bar.locator('.told').waitFor({ state: 'detached' });

    await t.view('Process');
    await page.locator('.bar [data-act=add-task]').click();
    await dialog.locator('[name=name]').fill('Pack kit');
    await dialog.locator('[name=at]').fill('09:00');
    await dialog.locator('[name=duration]').fill('10');
    await t.save();
    await t.done(5, /./);

    for (const [number, target, how, words] of [
      [6, 'Boxes', 'down', /3 become 2/],
      [7, 'Kits', 'up', /one box into one kit/]
    ]) {
      await side.locator('[data-act=add-change]').click();
      await dialog.locator('[name=target]').selectOption({ label: target });
      await dialog.locator('[name=how]').selectOption(how);
      await dialog.locator('[name=value]').fill('1');
      await t.save();
      await t.done(number, words);
    }

    await t.screen('Simulate');
    await page.locator('.playbtn').click();
    await t.done(8, /Boxes went from 3 to 2 and Kits went from 0 to 1/);

    await t.view('Rules');
    await page.locator('.bar [data-act=add-rule]').click();
    await dialog.locator('[name=object]').selectOption({ label: 'Boxes' });
    await t.save();
    await t.done(9, /checks your rule/);

    await t.screen('Model');
    await t.view('Objects');
    await page.locator('.table [data-arg=boxes]').click();
    await t.set(QUANTITY, '0');
    await t.done(10, /breaks the rule/);

    assert.match(await t.bar.textContent(), /Select 1 problem/);
    await page.locator('#head .health').click();
    await t.done(11, /Pack kit used a box at 09:10/);

    await t.screen('Model');
    await t.set(QUANTITY, '2');
    await t.done(12, /holds again/);

    await t.screen('Editor');
    await page.locator('[data-act=pane-0][data-arg=generator]').click();
    await t.done(13, /Generator/);

    const code = page.locator('[data-code=left] textarea');
    await code.fill((await code.inputValue()).replace("'temperature_c', 0)", "'temperature_c', 8)"));
    await t.done(14, /8 degrees warmer/);

    await t.screen('Simulate');
    await t.view('Timeline');
    /* The clock is already at the end from the last run. The step is to play it. */
    await t.points('#dock .playbtn');
    await page.waitForTimeout(1000);
    assert.equal(await t.bar.locator('.met').count(), 0);
    await page.locator('.playbtn').click();
    await t.done(15, /from 20 °C to 100 °C/);

    await t.screen('Editor');
    await page.locator('[data-act=pane-0][data-arg=constraints]').click();
    await t.done(16, /rule you made/);

    await t.bar.locator('[data-act=lesson-own]').click();
    await dialog.locator('[name=name]').fill('My own');
    await t.save();
    await page.waitForFunction(() => document.querySelector('.crumb.name')?.textContent.includes('My own'));
    assert.equal(await page.locator('.lesson, #guide').count(), 0);
    assert.equal(await page.evaluate(() => WorkSpecStudio.studio.model.tasks.length), 0);
  },
  /unpkg/,
  undefined,
  true,
  150000
);

visit('the tutorial says what is not right yet, and points at the control to use', async (page) => {
  await page.locator('.home [data-act=tutorial]').click();
  const t = tutorial(page);
  await t.at(1);
  await t.points('.bar .tab[data-arg=objects]');
  await t.view('Objects');
  await t.at(2);
  assert.equal(await t.bar.locator('.told').count(), 0, 'nothing is wrong before anything is done');
  await t.points('.table [data-act=select-object][data-arg=boxes]');
  await page.locator('.table [data-arg=boxes]').click();
  await t.points('#side [data-act=inspect][data-arg=start]');
  await t.side.locator('[data-act=inspect][data-arg=start]').click();
  await t.points(`#side ${QUANTITY}`);
  await t.set(QUANTITY, '5');
  await t.near(/Boxes starts at 5\. Make it 3\./);
  await t.points(`#side ${QUANTITY}`);
  /* Not while someone is typing, and not for a value that Studio has not taken. */
  await t.side.locator(QUANTITY).fill('3');
  await page.waitForTimeout(400);
  assert.equal(await t.bar.locator('.met').count(), 0);
  await t.side.locator(QUANTITY).press('Enter');
  await t.done(2, /3 empty boxes/);

  /* A finished step can be read again, and stays finished. */
  const files = (await t.now()).files;
  await t.bar.locator('[data-act=lesson-back]').click();
  await t.bar.getByText('Step 2 of 16').waitFor();
  await t.bar.locator('[data-act=lesson-forward]').click();
  await t.bar.getByText('Step 3 of 16').waitFor();
  assert.deepEqual((await t.now()).files, files);
});

visit(
  'leaving the tutorial asks first, and gives back the project that was open, unchanged',
  async (page) => {
    await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
    await page.evaluate(() => WorkSpecStudio.run('view-model', 'objects'));
    await page.evaluate(() => WorkSpecStudio.run('select-object', 'flour'));
    const t = tutorial(page);
    const mine = () =>
      page.evaluate(() => {
        const { project, screen, view, time } = WorkSpecStudio.studio;
        return {
          id: project.id,
          name: project.name,
          files: { ...project.files },
          screen,
          view: { ...view },
          time
        };
      });
    const before = await mine();
    await page.evaluate(() => WorkSpecStudio.run('tutorial'));
    await t.at(1);
    await t.view('Objects');
    await t.at(2);
    await page.locator('.table [data-arg=boxes]').click();
    await t.side.locator('[data-act=inspect][data-arg=start]').click();
    await t.set(QUANTITY, '3');
    await t.at(3);

    const leave = t.bar.locator('[data-act=lesson-leave]');
    await leave.click();
    assert.match(await t.dialog.textContent(), /You are on step 3 of 16/);
    await t.dialog.getByText('Stay', { exact: true }).click();
    await t.at(3);
    await leave.click();
    await t.dialog.getByText('Leave', { exact: true }).click();
    await page.waitForFunction(() => !document.querySelector('.lesson, #guide'));
    assert.deepEqual(await mine(), before);
    /* And again after the page is loaded anew. */
    await page.reload();
    await page.waitForFunction(() => document.body.dataset.ready);
    assert.equal(await page.locator('.lesson').count(), 0);
    assert.ok(!(await page.locator('body').textContent()).includes('Tutorial, nothing here is saved'));
  }
);

visit('several tasks or objects are chosen, moved, given away, copied and deleted together', async (page) => {
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
  await page.evaluate(() => WorkSpecStudio.run('view-model', 'process'));
  const chosen = () =>
    page.evaluate(() => {
      const now = WorkSpecStudio.studio.selection;
      return now ? now.ids || [now.id] : [];
    });
  const start = (id) => page.evaluate((x) => WorkSpecStudio.studio.model.taskById.get(x).start, id);
  const steps = () => page.evaluate(() => WorkSpecStudio.studio.model.tasks.length);
  const row = (id) => page.locator(`.table tr[data-key=${id}]`);
  const beside = { position: { x: 480, y: 10 } };
  await row('mix_dough').click(beside);
  await row('clean_equipment').click({ ...beside, modifiers: ['Shift'] });
  assert.deepEqual(await chosen(), ['mix_dough', 'knead_dough', 'clean_equipment']);
  assert.equal(await page.evaluate(() => getSelection().toString()), '', 'no text is selected');
  await row('clean_equipment').click({ ...beside, modifiers: ['ControlOrMeta'] });
  assert.deepEqual(await chosen(), ['mix_dough', 'knead_dough']);
  await row('knead_dough').locator('.rowlink').focus();
  await page.keyboard.press('Shift+ArrowDown');
  assert.deepEqual(await chosen(), ['mix_dough', 'knead_dough', 'clean_equipment']);
  assert.equal(await page.locator('.table tr[aria-selected=true]').count(), 3);
  assert.equal(await page.locator('#side h2').textContent(), '3 tasks');

  /* Their performers differ, and one choice gives all three to the same one. */
  const performer = page.locator('#side [data-set=give-performer]');
  assert.equal(
    await performer
      .locator('option:checked')
      .textContent()
      .then((x) => x.trim()),
    'Different'
  );
  await performer.selectOption('assistant');
  assert.equal(
    await page.evaluate(
      () => WorkSpecStudio.studio.model.everyone.find((one) => one.id === 'assistant').tasks.length
    ),
    5
  );
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await chosen().then((ids) => ids.length), 3, 'undo selects them again');
  await page.locator('#side [data-set=shift-by]').fill('half an hour');
  await page.locator('#side [data-set=shift-by]').press('Enter');
  assert.match(await page.locator('#side .error').textContent(), /length of time/);
  await page.locator('#side [data-set=shift-by]').fill('30');
  await page.locator('#side [data-act=shift]', { hasText: 'Later' }).click();
  assert.deepEqual([await start('mix_dough'), await start('knead_dough')], [445, 465]);
  assert.match(await page.locator('#toast').textContent(), /Moved 3 tasks 30 min later/);
  await page.evaluate(() => WorkSpecStudio.run('undo'));
  assert.equal(await start('mix_dough'), 415, 'one step of undo for all of them');

  /* On the timeline they are dragged together, and each keeps its distance from the others. */
  await page.evaluate(() => WorkSpecStudio.run('view-simulate', 'timeline'));
  assert.equal(await page.locator('.tl .task[aria-pressed=true]').count(), 3);
  /* The timeline is drawn again once it knows its width. A press before that is on a bar that is replaced. */
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const bar = await page.locator('.tl [data-bar=knead_dough]').boundingBox();
  await page.mouse.move(bar.x + 6, bar.y + 8);
  await page.mouse.down();
  await page.mouse.move(bar.x + 60, bar.y + 8, { steps: 4 });
  assert.equal(await page.locator('.tl .task.lifted').count(), 3);
  await page.mouse.up();
  const moved = (await start('mix_dough')) - 415;
  assert.ok(moved > 0);
  assert.deepEqual([await start('knead_dough'), await start('clean_equipment')], [435 + moved, 450 + moved]);
  await page.locator('.tl [data-bar=knead_dough]').focus();
  await page.keyboard.press('Alt+ArrowLeft');
  assert.equal(await start('mix_dough'), 410 + moved);
  await page.evaluate(() => WorkSpecStudio.run('undo'));
  await page.evaluate(() => WorkSpecStudio.run('undo'));
  assert.equal(await start('mix_dough'), 415);

  const before = await steps();
  await page.keyboard.press('ControlOrMeta+d');
  assert.equal(await steps(), before + 3);
  assert.deepEqual(await chosen(), ['mix_dough_copy', 'knead_dough_copy', 'clean_equipment_copy']);
  await page.keyboard.press('Backspace');
  assert.equal(await steps(), before);
  assert.deepEqual(await chosen(), []);
  await page.locator('#toast button', { hasText: 'Undo' }).click();
  assert.equal(await steps(), before + 3);
  /* The message goes with the edit it was about, and so does its button. */
  assert.equal(await page.locator('#toast').textContent(), 'Undone: delete 3 tasks.');
  assert.equal(await page.locator('#toast button').count(), 0);

  /* Objects, and the menu where the pointer is, anywhere on a row. */
  await page.evaluate(() => WorkSpecStudio.run('view-model', 'objects'));
  await page.keyboard.press('ControlOrMeta+a');
  const all = await chosen();
  assert.equal(all.length, await page.locator('.table.things .rowlink').count());
  await page.locator(`.table tr[data-key=${all[1]}]`).click(beside);
  await page.locator(`.table tr[data-key=${all[2]}]`).click({ ...beside, modifiers: ['ControlOrMeta'] });
  await page.locator(`.table tr[data-key=${all[2]}]`).click({ ...beside, button: 'right' });
  assert.deepEqual((await chosen()).sort(), [all[1], all[2]].sort(), 'the menu is for all of them');
  await page.locator('.menu button', { hasText: 'Duplicate' }).click();
  assert.equal(await page.locator('.table.things .rowlink').count(), all.length + 2);
  assert.equal(await page.locator('#side h2').textContent(), '2 objects');
});

visit('a clash names its tasks and its time, in both of them, and offers two ways out', async (page) => {
  await emptyProject(page, 'Clash');
  await page.evaluate(() => {
    const { studio, recompute, render } = WorkSpecStudio;
    const doc = JSON.parse(studio.project.files.start);
    const person = (id, name) => ({ id, type: 'actor', name, properties: { state: 'idle', role: 'baker' } });
    doc.simulation.world.objects = [person('baker', 'Baker'), person('ann', 'Ann'), person('cy', 'Cy')];
    const task = (id, name, actor_id, start, duration) => ({ id, name, actor_id, start, duration });
    doc.simulation.process.tasks = [
      task('mix', 'Mix', 'baker', '08:00', '30m'),
      task('phone', 'Phone', 'baker', '08:10', '20m'),
      task('sweep', 'Sweep', 'ann', '08:00', '1h')
    ];
    studio.project.files.start = JSON.stringify(doc, null, 2);
    recompute();
    render();
  });
  const clash = 'Baker is needed by “Mix” and “Phone” from 08:10 to 08:30';
  const phone = () =>
    page.evaluate(() =>
      JSON.parse(WorkSpecStudio.studio.project.files.start).simulation.process.tasks.find(
        (task) => task.id === 'phone'
      )
    );
  await page.locator('#head .health').click();
  const detail = page.locator('.pdet');
  await detail.getByRole('heading', { name: clash }).waitFor();
  await detail.getByText('Go to 08:10', { exact: true }).click();
  assert.equal(await clock(page), 490);
  for (const id of ['mix', 'phone']) {
    await page.evaluate((x) => WorkSpecStudio.run('select-task', x), id);
    await page.locator('#side .entry.bad').getByText(clash).waitFor();
  }
  await page.locator('#side .entry.bad').click();
  await detail.getByText('Give it to someone else', { exact: true }).click();
  assert.deepEqual(
    (await page.locator('.menu button').allInnerTexts()).map((text) => text.replace(/\s+/g, ' ')),
    ['Cy Free then', 'Ann Busy then', 'New performer…']
  );
  await page.locator('.menu button').first().click();
  assert.equal((await phone()).actor_id, 'cy');
  await page.locator('#head .health.ok').waitFor();
  await page.keyboard.press('ControlOrMeta+z');
  await detail.getByText('Start Phone after Mix', { exact: true }).click();
  await page.locator('#head .health.ok').waitFor();
  assert.deepEqual([(await phone()).depends_on, (await phone()).start], [['mix'], undefined]);
  await page.locator('#toast').getByText('starts at 08:30').waitFor();
  await page.locator('#toast').getByText('Undo').click();
  assert.equal((await phone()).start, '08:10');
});

visit(
  'the name of what holds now ends at the playhead, or follows it when there is no room',
  async (page) => {
    await page.evaluate(() => WorkSpecStudio.run('open-sample', 'restaurant_kitchen'));
    await go(page, 'Simulate');
    await page.locator('.tl .band.on').first().waitFor();
    let inside = 0;
    for (const part of [0, 0.31, 0.5, 0.77, 1]) {
      const seen = await page.evaluate(async (at) => {
        const { model } = WorkSpecStudio.studio;
        WorkSpecStudio.run('go-time', String(model.start + (model.end - model.start) * at));
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        const line = document.querySelector('.tl-over .head-line').getBoundingClientRect();
        return [...document.querySelectorAll('.tl .band.on')].map((band) => {
          const value = band.querySelector('b');
          const { left, right } = band.getBoundingClientRect();
          if (!value) return { left, right, line: line.left, need: Infinity };
          const words = document.createRange();
          words.selectNodeContents(value);
          const box = words.getBoundingClientRect();
          return {
            text: value.textContent,
            left,
            right,
            line: line.left,
            need: box.width + 16,
            shown: getComputedStyle(value).opacity === '1',
            twice:
              (getComputedStyle(value).opacity === '1') ===
              band.closest('.state').querySelector('.val').offsetWidth > 0,
            before: line.left - box.right,
            after: box.left - line.right
          };
        });
      }, part);
      assert.ok(seen.length > 5, `only ${seen.length} values at ${part}`);
      for (const band of seen) {
        assert.ok(!band.twice, `${band.text} is written once at ${part}`);
        if (band.line - band.left > band.need) {
          inside += 1;
          assert.ok(band.shown, `${band.text} has room before the playhead at ${part}`);
          assert.ok(band.before > 2 && band.before < 10, `${band.text} ends ${band.before}px before it`);
        } else if (band.need - (band.line - band.left) > 3 && band.right - band.line > band.need)
          assert.ok(band.shown && band.after > 2, `${band.text} follows the playhead at ${part}`);
      }
    }
    assert.ok(inside > 20, `only ${inside} names were in the dark part`);
  }
);

visit('figures have one width, so times line up and the clock never moves', async (page) => {
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
  await go(page, 'Model');
  const widths = await page.evaluate(() => {
    const clock = document.querySelector('#dock [data-clock]');
    const range = document.createRange();
    return [420, 500, 600].flatMap((weight) =>
      [12, 13, 20].map((size) => {
        clock.style.font = `${weight} ${size}px 'Clash Grotesk'`;
        const seen = [...'0123456789'].map((digit) => {
          clock.textContent = `${digit}${digit}:${digit}${digit}`;
          range.selectNodeContents(clock);
          return range.getBoundingClientRect().width.toFixed(1);
        });
        return new Set(seen).size;
      })
    );
  });
  assert.deepEqual(widths, Array(9).fill(1));
});

visit(
  'without the code editor from the network, a plain text box edits the same files',
  async (page) => {
    await page.locator('[data-act=open-demo]').click();
    await go(page, 'Editor');
    const box = page.locator('.pane textarea').first();
    await box.waitFor();
    const text = await box.inputValue();
    assert.equal(text, (await files(page)).start);
    await box.fill(text.replace('"simulation"', '"simulation'));
    await page.locator('.banner').waitFor();
    assert.match(await page.locator('.banner').innerText(), /line 2/i);
    await box.fill(text.replace('"duration": "20m"', '"duration": "21m"'));
    await page.waitForFunction(
      () =>
        /"21m"/.test(WorkSpecStudio.studio.project.files.start) &&
        WorkSpecStudio.studio.model &&
        !WorkSpecStudio.studio.stale
    );
    /* An input method ends its composition before the input event in Firefox. The text must survive. */
    await box.evaluate((area) => {
      area.dispatchEvent(new CompositionEvent('compositionstart'));
      area.setRangeText(
        'Sauté',
        area.value.indexOf('"title": "') + 10,
        area.value.indexOf('"title": "') + 10
      );
      area.dispatchEvent(new CompositionEvent('compositionend'));
    });
    await page.waitForFunction(() => /"title": "Sauté/.test(WorkSpecStudio.studio.project.files.start));
    assert.match(await box.inputValue(), /"title": "Sauté/);
    await saved(page, 'Saved in this browser');
  },
  /unpkg\.com/
);

visit(
  'while the code editor is slow to come, a plain one works, and hands over what was typed',
  async (page, release) => {
    await page.locator('[data-act=open-demo]').click();
    await go(page, 'Editor');
    const box = page.locator('.pane textarea').first();
    assert.equal(await box.inputValue(), (await files(page)).start);
    await box.evaluate((area) => {
      const at = area.value.indexOf('"20m"') + 1;
      area.focus();
      area.setSelectionRange(at, at + 2);
    });
    await page.keyboard.type('2');
    const top = await box.evaluate((area) => area.scrollTop);
    assert.ok(top > 100, 'The cursor is not far enough down the file to test scrolling');
    release();
    await page.waitForSelector('.pane .view-line');
    const after = await page.evaluate(() => window.monaco.editor.getEditors()[0].getScrollTop());
    await page.keyboard.type('5');
    await page.waitForFunction(() => /"25m"/.test(WorkSpecStudio.studio.project.files.start));
    assert.ok(Math.abs(after - top) < 2, `The text moved from ${top} to ${after}`);
  },
  null,
  /unpkg\.com/
);

visit(
  'a copied task keeps what it changes, and one clash is one problem with its results under it',
  async (page) => {
    await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
    await page.evaluate(() => {
      WorkSpecStudio.studio.screen = 'model';
      WorkSpecStudio.studio.view.model = 'process';
      WorkSpecStudio.run('select-task', 'mix_dough');
    });
    const before = await files(page);
    await page.keyboard.press('ControlOrMeta+d');
    await page.locator('#toast').getByText('10 changes came along').waitFor();
    assert.match(await page.locator('#toast').innerText(), /when Baker is free/);
    const after = await files(page);
    assert.match(after.changes, /task\("mix_dough_copy"\)/);
    assert.equal(await page.locator('#side .does li').count(), 10);
    await page.keyboard.press('ControlOrMeta+z');
    assert.deepEqual(await files(page), before);
    /* Two tasks at once, by hand: one cause, and four tasks that wait for it. */
    await page.evaluate(async () => {
      const { edit } = await import('/assets/js/studio/session.js');
      edit(({ process: { tasks } }) => {
        const mix = tasks.findIndex((task) => task.id === 'mix_dough');
        const { start, ...copy } = structuredClone(tasks[mix]);
        tasks.splice(mix + 1, 0, { ...copy, id: 'again', name: 'Again', depends_on: ['mix_dough'] });
      });
    });
    await page.getByText('3 problems').click();
    assert.equal(await page.locator('.pitem:not(.fold)').count(), 3);
    await page.getByText('4 tasks cannot start because of this').click();
    assert.equal(await page.locator('.pitem.after').count(), 4);
    await page.locator('.pitem.after').first().click();
    assert.match(await page.locator('.pdet').innerText(), /Put that right first:\s+Baker is needed by/);
  }
);

visit(
  'a mistake in any source names its line, and no rule claims a result until it is right',
  async (page) => {
    await page.evaluate(() => WorkSpecStudio.run('open-sample', 'steam_sterilisation'));
    const good = await files(page);
    const put = (file, text) =>
      page.evaluate(
        async ([file, text]) => {
          const { change, recompute } = await import('/assets/js/studio/session.js');
          const { studio, render } = WorkSpecStudio;
          change({ [file]: text });
          recompute();
          studio.screen = 'simulate';
          studio.view.simulate = 'rules';
          render();
        },
        [file, text]
      );
    const banner = page.locator('.banner.bad');
    const rules = await page.evaluate(() => WorkSpecStudio.studio.model.constraints.length);
    const lineOf = (text, part) => text.slice(0, text.indexOf(part)).split('\n').length;
    for (const [file, name, text, line] of [
      ['changes', 'Changes', good.changes.replace('});', ';'), 3],
      ['generator', 'the Generator', 'const a = 1;\nconst b = [1 2];\n', 2],
      [
        'constraints',
        'Constraints',
        good.constraints.replace('return', 'retrun x'),
        lineOf(good.constraints, 'return')
      ]
    ]) {
      await put(file, text);
      await banner.getByText(`Line ${line} of ${name} has a mistake:`).waitFor();
      assert.doesNotMatch(await banner.innerText(), /execute|SyntaxError/);
      assert.equal(await page.getByText('Not checked', { exact: true }).count(), rules, file);
      assert.equal(await page.getByText('Holds', { exact: true }).count(), 0, file);
      assert.match(await page.locator('.health').innerText(), /1 problem/);
      await banner.getByText(`Open line ${line}`).click();
      assert.equal(await page.evaluate(() => WorkSpecStudio.studio.file), file);
      await put(file, good[file]);
      assert.equal(await banner.count(), 0);
      assert.equal(await page.getByText('Holds', { exact: true }).count(), rules, file);
    }
    /* One that ends too early, and one that reads well but stops when it loads. */
    for (const [text, words] of [
      ['const a = 1;\nWorkSpec.\n\n', 'Line 2 of Changes has a mistake: Something is missing at the end.'],
      ['const a = 1;\nnope(a);\n', 'Line 2 of Changes has a mistake: Nothing here is called nope.']
    ]) {
      await put('changes', text);
      await banner.getByText(words).waitFor();
    }
    /* Reading a file to find its mistake never runs it. */
    await put('changes', '});\nglobalThis.ran = true;\n(function(){');
    await banner.getByText('Line 1 of Changes').waitFor();
    assert.equal(await page.evaluate(() => globalThis.ran), undefined);
  }
);

visit('Undo and Redo are buttons that name the edit', async (page) => {
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
  const undo = page.locator('#head [data-act=undo]');
  const redo = page.locator('#head [data-act=redo]');
  assert.ok((await undo.isDisabled()) && (await redo.isDisabled()));
  assert.equal(await undo.getAttribute('aria-label'), 'Nothing to undo');
  const before = await files(page);
  await page.evaluate(() => WorkSpecStudio.run('select-task', 'bake_bread'));
  const duration = page.locator('#side [data-set=duration]');
  await duration.fill('40m');
  await duration.press('Tab');
  assert.equal(await undo.getAttribute('aria-label'), 'Undo change the duration of Bake bread');
  await undo.focus();
  await page.keyboard.press('Enter');
  assert.deepEqual(await files(page), before);
  await page.locator('#toast').getByText('Undone: change the duration of Bake bread.').waitFor();
  /* The button that was pressed has nothing left to do, so the other one takes the focus. */
  assert.equal(await page.evaluate(() => document.activeElement.dataset.act), 'redo');
  await page.keyboard.press('Enter');
  assert.match((await files(page)).start, /"duration": "40m"/);
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('.palette input').fill('undo');
  await page.locator('.palette').getByText('Undo change the duration of Bake bread').waitFor();
});

visit('search knows what else people call a command', async (page) => {
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
  const find = async (words) => {
    await page.evaluate((words) => WorkSpecStudio.run('search', words), words);
    await page.locator('.palette input').fill(words);
    const found = await page.locator('.palette [role=option] .cut').allInnerTexts();
    await page.keyboard.press('Escape');
    return found;
  };
  await page.evaluate(() => WorkSpecStudio.run('select-task', 'bake_bread'));
  for (const [words, command] of [
    ['constraint', 'New rule'],
    ['add person', 'Add person'],
    ['person', 'Add object'],
    ['copy', 'Duplicate what is selected'],
    ['clone project', 'Duplicate project'],
    ['history', 'Restore a checkpoint'],
    ['dark', 'Change theme']
  ])
    assert.ok((await find(words)).includes(command), `${words}: ${command}`);
  assert.equal((await find('9am'))[0], 'Go to 09:00');
  assert.deepEqual(await find('zzz'), []);
  /* A sample has nothing to delete. A project does, and it asks first. */
  assert.ok(!(await find('delete project')).includes('Delete project'));
  await page.evaluate(() => WorkSpecStudio.run('screen', 'projects'));
  await page.locator('[data-act=new]').first().click();
  await page.locator('.dialog [type=submit]').click();
  await page.waitForSelector('#head .crumb.name');
  assert.equal((await find('delete project'))[0], 'Delete project');
  /* It waits for an answer, so the test does not wait for it. */
  await page.evaluate(() => {
    WorkSpecStudio.run('delete-project');
  });
  await page.locator('.dialog h2').getByText('Delete “').waitFor();
});

visit('what was added gets the keyboard, and an object says what it is', async (page) => {
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
  const show = (screen, view) =>
    page.evaluate(
      ([screen, view]) => {
        const { studio, render } = WorkSpecStudio;
        studio.screen = screen;
        studio.view[screen] = view;
        render();
      },
      [screen, view]
    );
  const held = () =>
    page.evaluate(() => {
      const { dataset, tagName } = document.activeElement;
      return [dataset.act || tagName, dataset.arg, WorkSpecStudio.studio.selection?.id];
    });
  const add = async (name) => {
    await page.locator('.dialog [name=name]').fill(name);
    await page.keyboard.press('Enter');
  };
  /* N adds a task, wherever nobody is typing. */
  await show('model', 'process');
  await page.locator('#main').focus();
  await page.keyboard.press('n');
  await add('Cool the bread');
  await page.locator('.dialog').waitFor({ state: 'detached' });
  assert.deepEqual(await held(), ['select-task', 'cool_the_bread', 'cool_the_bread']);
  await show('simulate', 'timeline');
  await page.keyboard.press('ControlOrMeta+k');
  await page.locator('.palette input').fill('add task');
  await page.keyboard.press('Enter');
  await add('Sweep up');
  await page.locator('.dialog').waitFor({ state: 'detached' });
  assert.deepEqual(await held(), ['select-task', 'sweep_up', 'sweep_up']);
  /* In a view that does not show tasks, its name in the inspector. */
  await show('model', 'physical');
  await page.evaluate(() => WorkSpecStudio.run('add-task'));
  await add('Lock up');
  await page.locator('.dialog').waitFor({ state: 'detached' });
  assert.equal(await page.evaluate(() => document.activeElement.value), 'Lock up');

  /* Nothing is a person by default. */
  await show('model', 'objects');
  await page.evaluate(() => WorkSpecStudio.run('add-object'));
  assert.equal(await page.locator('.dialog [name=type]:checked').count(), 0);
  await add('Proofer');
  await page.locator('.dialog .error').getByText('Choose what Proofer is.').waitFor();
  assert.equal(await page.locator('.dialog [name=name]').inputValue(), 'Proofer');
  await page.locator('.dialog [name=type][value=equipment]').check();
  await page.locator('.dialog [type=submit]').click();
  await page.locator('.dialog').waitFor({ state: 'detached' });
  assert.deepEqual(await held(), ['select-object', 'proofer', 'proofer']);
  assert.equal(await page.evaluate(() => WorkSpecStudio.studio.model.byId.get('proofer').type), 'equipment');
  await page.evaluate(() => WorkSpecStudio.run('add-object', 'actor'));
  assert.equal(await page.locator('.dialog [name=type]:checked').inputValue(), 'actor');
});

visit('a start that is too early can be changed, or taken away', async (page) => {
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
  const early = () =>
    page.evaluate(async () => {
      const { edit } = await import('/assets/js/studio/session.js');
      edit((sim) => {
        sim.process.tasks.find((task) => task.id === 'knead_dough').start = '07:00';
      });
      WorkSpecStudio.studio.screen = 'simulate';
      WorkSpecStudio.studio.view.simulate = 'problems';
      WorkSpecStudio.render();
    });
  const start = () =>
    page.evaluate(() => {
      const task = WorkSpecStudio.studio.model.taskById.get('knead_dough');
      return [task.start, task.fixed];
    });
  await early();
  await page.locator('.pdet').getByText('Start it at 07:15').click();
  assert.deepEqual(await start(), [435, true]);
  await page.evaluate(() => WorkSpecStudio.run('undo'));
  await page.locator('.pdet').getByText('Start it when Mix dough finishes').click();
  assert.deepEqual(await start(), [435, false]);
  await page.locator('.health').getByText('No problems').waitFor();
});

visit(
  'the Agent panel says the one thing to do next, whatever is missing',
  async (page) => {
    let health = null;
    await page.route('http://127.0.0.1:4317/health', (route) =>
      health
        ? route.fulfill({ json: { ok: true, ...health }, headers: { 'Access-Control-Allow-Origin': '*' } })
        : route.fallback()
    );
    await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
    await page.evaluate(() => WorkSpecStudio.run('agent'));
    const panel = page.locator('.talk');
    const command = panel.locator('.command code');
    assert.equal(await command.innerText(), 'node web/agent-bridge/server.mjs');
    await panel.getByRole('link', { name: 'Install it' }).waitFor();
    assert.equal(await panel.locator('textarea').isDisabled(), true);
    const connect = () => panel.getByRole('button', { name: 'Connect' }).click();
    await connect();
    await panel.getByText('Nothing answered at http://127.0.0.1:4317.').waitFor();
    health = { codexAvailable: false, codexSignedIn: false };
    await connect();
    await panel.getByText('it cannot find Codex').waitFor();
    assert.equal(await command.count(), 0);
    health = { codexAvailable: true, codexSignedIn: false };
    await connect();
    await panel.getByText('Codex is not signed in').waitFor();
    assert.equal(await command.innerText(), 'codex login');
    health = { codexAvailable: true, codexSignedIn: true };
    await connect();
    await page.waitForFunction(() => !document.querySelector('.talk > .sec'));
    assert.equal(await panel.locator('textarea').isDisabled(), false);
  },
  /127\.0\.0\.1:4317/
);

/* ---------- The emoji picker ---------- */
const PICK = 'ControlOrMeta+.';
const picker = (page) => page.locator('.emojis');
const pickerOpen = async (page) => {
  await page.keyboard.press(PICK);
  await page.waitForSelector('.emojis [role=option]');
};
const startsWithIcon = (page, id, kind = 'object') =>
  page.evaluate(
    ([one, what]) => {
      const { world, process } = JSON.parse(WorkSpecStudio.studio.project.files.start).simulation;
      return (what === 'task' ? process.tasks : world.objects).find((x) => x.id === one).emoji;
    },
    [id, kind]
  );
/* Puts the cursor in the Starting State, a little way into the first place that holds the words. */
const cursorAt = (page, words, into, after = '') =>
  page.evaluate(
    ([find, plus, from]) => {
      const text = WorkSpecStudio.studio.project.files.start;
      const at = text.indexOf(find, Math.max(0, text.indexOf(from))) + plus;
      const editor = window.monaco?.editor.getEditors().find((one) => /start/.test(one.getModel()?.uri.path));
      if (editor) {
        editor.setPosition(editor.getModel().getPositionAt(at));
        editor.revealPosition(editor.getPosition());
        editor.focus();
      } else {
        const box = document.querySelector('.code[data-file=start] textarea');
        box.focus();
        box.setSelectionRange(at, at);
      }
    },
    [words, into, after]
  );

visit('the emoji picker gives what is selected an icon, everywhere at once, as one undo', async (page) => {
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
  const before = await files(page);
  await page.evaluate(() => WorkSpecStudio.run('select-task', 'bake_bread'));
  await page.locator('.rowlink[data-arg=bake_bread]').focus();
  await pickerOpen(page);
  assert.equal(await page.evaluate(() => document.activeElement.type), 'search');
  assert.equal(await picker(page).getAttribute('aria-label'), 'Icon for Bake bread');

  /* A cook is three characters in a row, and has to stay one. */
  await page.keyboard.insertText('🧑‍🍳');
  await page.keyboard.press('Enter');
  assert.equal(await picker(page).count(), 0);
  assert.equal(await startsWithIcon(page, 'bake_bread', 'task'), '🧑‍🍳');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.arg), 'bake_bread');
  assert.match(await page.locator('.rowlink[data-arg=bake_bread]').innerText(), /🧑‍🍳/);
  assert.match(await page.locator('.side-head h2').innerText(), /^🧑‍🍳/);
  assert.match(await page.locator('#side .face').innerText(), /🧑‍🍳/);
  await go(page, 'Simulate');
  assert.match(await page.locator('.tl .task[data-bar=bake_bread]').innerText(), /🧑‍🍳/);
  await page.evaluate(() => WorkSpecStudio.run('undo'));
  assert.match(await page.locator('#toast').innerText(), /change the icon of Bake bread/);
  assert.deepEqual(await files(page), before);
  assert.doesNotMatch(await page.locator('.tl .task[data-bar=bake_bread]').innerText(), /🧑‍🍳/);

  /* It can be taken away, and the one that would fit is then offered, though not written. */
  await page.locator('#side .face [data-act=icon-open]').click();
  await picker(page).getByRole('button', { name: 'Remove the icon' }).click();
  assert.equal(await startsWithIcon(page, 'bake_bread', 'task'), undefined);
  const offer = page.locator('#side .face.offer [data-act=icon-take]');
  const offered = (await offer.innerText()).trim();
  assert.ok(offered);
  await offer.click();
  assert.equal(await startsWithIcon(page, 'bake_bread', 'task'), offered);

  /* An icon that is not in the set is still an icon: it is shown, it is marked, and Escape keeps it. */
  await page.evaluate(async () => {
    const { edit } = await import('/assets/js/studio/session.js');
    edit((sim) => (sim.process.tasks.find((task) => task.id === 'bake_bread').emoji = '👩🏽‍🍳'));
  });
  assert.equal(await page.locator('#side .face.offer').count(), 0);
  assert.match(await page.locator('#side .face').innerText(), /👩🏽‍🍳/);
  await page.locator('#side .face [data-act=icon-open]').click();
  const now = picker(page).locator('[data-group=now] [aria-current=true]');
  assert.equal(await now.getAttribute('data-emoji'), '👩🏽‍🍳');
  await page.keyboard.press('Escape');
  assert.equal(await startsWithIcon(page, 'bake_bread', 'task'), '👩🏽‍🍳');

  /* The plan draws objects too. */
  await page.evaluate(() => WorkSpecStudio.run('select-object', 'oven'));
  await page.evaluate(() => WorkSpecStudio.run('screen', 'model'));
  await page.evaluate(() => WorkSpecStudio.run('view-model', 'physical'));
  await page.evaluate(() => WorkSpecStudio.run('select-object', 'oven'));
  await pickerOpen(page);
  await page.keyboard.insertText('🦄');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /🦄/.test(document.querySelector('.canvas').textContent));
});

visit('a new thing is offered an icon that follows its name, and keeps only a chosen one', async (page) => {
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
  await page.evaluate(() => WorkSpecStudio.run('add-object'));
  const name = page.locator('.dialog [name=name]');
  const offer = page.locator('.dialog .face.offer [data-act=icon-take]');
  await name.fill('Delivery truck');
  await page.waitForFunction(() =>
    /[🚚🚛]/u.test(document.querySelector('.dialog .face.offer')?.textContent)
  );
  await name.fill('Thermometer');
  await page.waitForFunction(() => document.querySelector('.dialog .face.offer')?.textContent.includes('🌡'));
  await pickerOpen(page);
  assert.equal(await page.locator('.emojis section').first().getAttribute('data-group'), 'suggested');
  assert.match(await page.locator('.emojis [aria-selected=true]').innerText(), /🌡/);
  /* Escape closes the picker and leaves the dialog, with the cursor back in the name. */
  await page.keyboard.press('Escape');
  assert.equal(await picker(page).count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement.name), 'name');

  /* A name that says nothing leaves it to the type. */
  await page.locator('.dialog [name=type][value=actor]').check();
  await name.fill('Alice');
  await offer.waitFor();
  await name.fill('Thermometer');

  /* An offer that nobody takes is not written. */
  await page.locator('.dialog [name=type][value=equipment]').check();
  await page.locator('.dialog [type=submit]').click();
  assert.equal(await startsWithIcon(page, 'thermometer'), undefined);

  await page.evaluate(() => WorkSpecStudio.run('add-task'));
  await page.locator('.dialog [name=name]').fill('Clean the kettle');
  await offer.click();
  assert.equal(await page.locator('.dialog .face.offer').count(), 0);
  await page.locator('.dialog [type=submit]').click();
  assert.ok(await startsWithIcon(page, 'clean_the_kettle', 'task'));
});

visit('the emoji picker works from the keyboard alone, and remembers what was chosen', async (page) => {
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
  await page.evaluate(() => WorkSpecStudio.run('select-object', 'oven'));
  await page.evaluate(() => WorkSpecStudio.run('inspect', 'start'));
  const at = () => page.locator('.emojis [aria-selected=true]').getAttribute('data-emoji');
  const focused = () => page.evaluate(() => document.activeElement.className || document.activeElement.type);
  await pickerOpen(page);
  await page.keyboard.type('zzqq');
  await page.locator('.emojis').getByText('No icon matches “zzqq”').waitFor();
  await page.keyboard.press('Enter');
  assert.equal(await picker(page).count(), 1);
  await picker(page).getByRole('button', { name: 'Clear the search' }).click();
  assert.equal(await page.locator('.emojis input').inputValue(), '');
  assert.equal(await focused(), 'input');

  /* Right and left along a row, down across the sections, and back to the same column. */
  const first = await at();
  await page.keyboard.press('ArrowRight');
  assert.notEqual(await at(), first);
  await page.keyboard.press('ArrowDown');
  const group = () =>
    page.evaluate(
      () => document.querySelector('.emojis [aria-selected=true]').closest('section').dataset.group
    );
  assert.notEqual(await group(), 'suggested');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await at(), first);

  /* Tab goes to the groups, then to the icons. Whatever is typed there goes to the search. */
  await page.keyboard.press('Tab');
  await page.keyboard.press('ArrowRight');
  const second = await page.evaluate(() => document.activeElement.dataset.jump);
  assert.equal(await group(), second);
  await page.keyboard.press('Tab');
  assert.equal(await focused(), 'icons');
  await page.keyboard.type('fire');
  assert.equal(await page.locator('.emojis input').inputValue(), 'fire');
  await page.keyboard.press('ArrowDown');
  const chosen = await at();
  await page.keyboard.press('Enter');
  assert.equal(await startsWithIcon(page, 'oven'), chosen);

  await load(page);
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
  await page.evaluate(() => WorkSpecStudio.run('select-object', 'flour'));
  await pickerOpen(page);
  const kept = page.locator('.emojis [data-group=recent] [role=option]');
  assert.equal(await kept.first().getAttribute('data-emoji'), chosen);

  /* The same keys put it away. */
  await page.keyboard.press(PICK);
  assert.equal(await picker(page).count(), 0);

  /* Any other text takes an emoji at the cursor. An ID does not. */
  await page.evaluate(() => WorkSpecStudio.run('deselect'));
  const find = page.locator('.bar input[type=search]');
  await find.fill('ab');
  await find.press('ArrowLeft');
  await pickerOpen(page);
  assert.equal(await page.locator('.emojis [data-group=suggested]').count(), 0);
  await page.keyboard.insertText('🦄');
  await page.keyboard.press('Enter');
  assert.equal(await find.inputValue(), 'a🦄b');
  assert.equal(await page.evaluate(() => WorkSpecStudio.studio.search.process), 'a🦄b');
});

/* The same steps in the plain editor and in the full one. */
const inTheEditor = async (page) => {
  await go(page, 'Editor');
  const before = await files(page);
  const old = await startsWithIcon(page, 'bake_bread', 'task');
  await cursorAt(page, '"emoji": "', 11, '"id": "bake_bread"');
  await pickerOpen(page);
  assert.equal(await picker(page).getAttribute('aria-label'), 'Icon for Bake bread');
  await page.keyboard.insertText('🧑‍🍳');
  await page.keyboard.press('Enter');
  const after = await files(page);
  assert.equal(await startsWithIcon(page, 'bake_bread', 'task'), '🧑‍🍳');
  const place = before.start.indexOf(`"${old}"`, before.start.indexOf('"id": "bake_bread"')) + 1;
  assert.equal(
    after.start,
    before.start.slice(0, place) + '🧑‍🍳' + before.start.slice(place + old.length),
    'only the value changes'
  );
  await page.waitForFunction(() => document.activeElement.closest('.code[data-file=start]'));
  await page.evaluate(() => WorkSpecStudio.run('undo'));
  assert.deepEqual(await files(page), before);

  /* Inside other text it goes in at the cursor. */
  await cursorAt(page, 'Bake', 4, '"id": "bake_bread"');
  const named = before.start.indexOf('Bake', before.start.indexOf('"id": "bake_bread"'));
  if (named >= 0) {
    await pickerOpen(page);
    await page.keyboard.insertText('🦄');
    await page.keyboard.press('Enter');
    await page.waitForFunction(
      (text) => WorkSpecStudio.studio.project.files.start === text,
      `${before.start.slice(0, named + 4)}🦄${before.start.slice(named + 4)}`
    );
    await page.evaluate(() => WorkSpecStudio.run('undo'));
    assert.deepEqual(await files(page), before);
  }

  /* A task that has no icon gets the field, and nothing else in the file moves. */
  await page.evaluate(async () => {
    const { edit } = await import('/assets/js/studio/session.js');
    edit((sim) => delete sim.process.tasks.find((task) => task.id === 'bake_bread').emoji);
  });
  const bare = await files(page);
  await cursorAt(page, '"duration"', 3, '"id": "bake_bread"');
  await pickerOpen(page);
  assert.match(await page.locator('.emojis .modes').innerText(), /Add an icon to Bake bread/);
  const first = await page.locator('.emojis [aria-selected=true]').getAttribute('data-emoji');
  await page.keyboard.press('Enter');
  assert.equal(await startsWithIcon(page, 'bake_bread', 'task'), first);
  const lines = (await files(page)).start.split('\n');
  const kept = bare.start.split('\n').filter((line) => !lines.includes(line));
  assert.ok(kept.length <= 1, `These lines changed: ${kept.join('\n')}`);

  /* Between things, an emoji would break the file. */
  await cursorAt(page, '"simulation"', 14);
  await page.keyboard.press(PICK);
  await page.locator('#toast').getByText('An emoji here would break the file').waitFor();
  assert.equal(await picker(page).count(), 0);
};
visit(
  'the emoji picker opens at the cursor in the plain editor',
  async (page) => {
    await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
    await inTheEditor(page);
  },
  /unpkg\.com/
);
visit('the emoji picker opens at the cursor in the full editor, over its own Quick Fix', async (page) => {
  await page.evaluate(() => WorkSpecStudio.run('open-sample', 'breadmaking'));
  await go(page, 'Editor');
  await page.waitForSelector('.monaco-editor .view-line', { timeout: 30000 });
  await inTheEditor(page);
});
