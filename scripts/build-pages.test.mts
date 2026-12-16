/**
 * build-pages.sh makes the GitHub Pages demo. The ways it can be wrong: it deletes a folder it did not
 * make, it builds with the wrong base path so every link and icon 404s, it ships a server route that
 * cannot run on static hosting, or it leaves the real Voice Quiz where the demo's panel should be.
 */
import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { type TestContext } from 'node:test';
import { writeFileSet } from '../quiz/lib/exam-v2.ts';
import { plainFiles } from '../quiz/lib/plain-exam-fixture.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(root, 'scripts/build-pages.sh');
const hasPnpm = spawnSync('pnpm', ['--version'], { encoding: 'utf8' }).status === 0;

function scratch(t: TestContext): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'build-pages-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Every .html file under a folder. */
function htmlFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return htmlFiles(full);
    return entry.name.endsWith('.html') ? [full] : [];
  });
}

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(full);
    return [full];
  });
}

function build(out: string, env: Record<string, string> = {}) {
  const result = spawnSync('bash', [script, out], { encoding: 'utf8', timeout: 800_000, env: { ...process.env, ...env } });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

test('it refuses to replace a folder it did not make, and leaves it alone', (t) => {
  const base = scratch(t);
  const out = path.join(base, 'site');
  const temp = path.join(base, 'tmp');
  mkdirSync(out);
  mkdirSync(temp);
  writeFileSync(path.join(out, 'precious.txt'), 'mine');
  const run = build(out, { TMPDIR: temp });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /was not made by this script/);
  assert.equal(readFileSync(path.join(out, 'precious.txt'), 'utf8'), 'mine');
  // The script's own temporary folders (the empty private store) are removed on a refusal too.
  assert.deepEqual(readdirSync(temp), []);
});

test('it refuses a base path that does not start with a slash', (t) => {
  const run = build(path.join(scratch(t), 'site'), { QUIZ_BASE_PATH: 'demo' });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /QUIZ_BASE_PATH must be empty or start with \//);
});

test('it refuses a private reading store located inside the repository', (t) => {
  const out = path.join(scratch(t), 'site');
  const run = build(out, { QUIZ_PRIVATE_DIR: path.join(root, 'quiz/private-reading-fixture') });
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /Private readings must be stored outside the repository/);
  assert.equal(existsSync(out), false);
});

test('the demo files that replace the server features exist, laid out like quiz/', () => {
  for (const page of ['voice', 'read', 'progress']) {
    const file = path.join(root, 'pages-static/app', page, 'page.tsx');
    assert.ok(existsSync(file), file);
    assert.match(readFileSync(file, 'utf8'), /LocalOnlyPanel/);
  }
  // Practice filters in the browser on the demo; the real page, which filters on the server, stays.
  assert.match(readFileSync(path.join(root, 'pages-static/app/practice/page.tsx'), 'utf8'), /PracticeView/);
  for (const file of ['pages-static/components/practice-view.tsx', 'pages-static/lib/practice-filter.ts']) {
    assert.ok(existsSync(path.join(root, file)), file);
  }
  assert.match(readFileSync(path.join(root, 'quiz/app/practice/page.tsx'), 'utf8'), /searchParams/);
  // Both Practice pages say their empty-filter message the same way: a status a screen reader announces.
  for (const file of ['quiz/app/practice/page.tsx', 'pages-static/components/practice-view.tsx']) {
    assert.match(readFileSync(path.join(root, file), 'utf8'), /<Text variant="notice" role="status">No questions available/, file);
  }
});

test(
  'it exports the whole demo under the base path, with no server routes, replacing an earlier output of its own',
  { skip: !hasPnpm && 'pnpm is not installed', timeout: 1_700_000 },
  (t) => {
    const out = path.join(scratch(t), 'site');
    // An earlier run's output, marked as the script marks it, holding a file the new site does not have: the one build below must replace it.
    mkdirSync(out);
    writeFileSync(path.join(out, '.nojekyll'), '');
    writeFileSync(path.join(out, 'stale.txt'), 'left by an earlier run');
    const privateRoot = path.join(scratch(t), 'private');
    const pageId = '1801';
    const privateText = 'Synthetic private fixture text; not course material.';
    const courseDir = path.join(privateRoot, 'agentic-architect', '12');
    mkdirSync(courseDir, { recursive: true });
    writeFileSync(path.join(courseDir, `${createHash('sha256').update(pageId).digest('hex')}.json`), JSON.stringify({
      pageId,
      title: 'Synthetic private fixture',
      text: privateText,
      savedAt: '2026-01-01T00:00:00.000Z',
    }));
    // A private exam in the same store: made up, with a title and a definition no other file holds. The demo is built from exams/ alone.
    const privateExam = plainFiles('private-notes', 'Quartz');
    privateExam['exam.json'] = { ...(privateExam['exam.json'] as object), visibility: 'private' };
    privateExam['glossary.yaml'] = 'entries:\n  - term: Alpha\n    meaning: A synthetic definition that only the private exam holds, for the demo build.\n    source: N\n';
    writeFileSet(privateExam, path.join(privateRoot, 'exams', 'private-notes'));
    const privateEnv = { QUIZ_BASE_PATH: '/demo-test', QUIZ_PRIVATE_DIR: privateRoot };
    const first = build(out, privateEnv);
    assert.equal(first.status, 0, first.stderr + first.stdout.slice(-2000));

    assert.ok(existsSync(path.join(out, '.nojekyll')));
    const home = readFileSync(path.join(out, 'index.html'), 'utf8');
    assert.match(home, /href="\/demo-test\/favicon\.png"/, 'the icon must carry the base path');
    assert.match(home, /Online demo\./, 'every page carries the demo banner');
    // The banner sits in the app's own container and has the yellow warning look, not a full-width grey bar.
    // Each part is its own check inside the banner's own element, so a reordered attribute does not fail it and a
    // copy of the sentence elsewhere on the page does not satisfy it.
    const banner = /<div ((?:[^>]*\s)?)data-testid="demo-banner"([^>]*)>(.*?)<\/div>/s.exec(home);
    assert.ok(banner, 'the banner has its own element');
    const [, before, after, inner] = banner;
    // Whole class names, never a word boundary: \bp-4\b would also match md:p-4, and \bbg-flag\b would match bg-flag-foreground.
    const classesOf = (attributes: string) => (/(?:^|\s)class="([^"]*)"/.exec(attributes)?.[1] ?? '').split(/\s+/);
    const wrapper = classesOf(`${before}${after}`);
    for (const token of ['max-w-4xl', 'mx-auto', 'px-4', 'pt-4']) assert.ok(wrapper.includes(token), `the banner is in the app container (${token})`);
    const warning = /<p ([^>]*)>(.*?)<\/p>/s.exec(inner);
    assert.ok(warning, 'the banner is a paragraph');
    const paragraph = warning[1] as string;
    const words = warning[2] as string;
    assert.match(paragraph, /(?:^|\s)role="note"/, 'the banner keeps its note role');
    const look = classesOf(paragraph);
    for (const token of ['bg-flag', 'text-flag-foreground', 'border-2', 'p-4', 'text-center']) assert.ok(look.includes(token), `the banner has the warning look (${token})`);
    assert.doesNotMatch(home, /<div role="note"/, 'the old full-width grey bar is gone');
    assert.match(words, /Online demo\.<\/strong> Study, Practice, Test exam, Flashcards and Glossary work here, and all\s+answers stay locally in your browser\.(?:<!-- -->)?\s+<a [^>]*>Clone it and serve it locally<\/a>\s+(?:<!-- -->)?to use all features\./, 'the banner says what works here, that answers stay in the browser, and links to the setup to use all features');
    assert.match(words, /features\. Not affiliated with Google: see(?:<!-- -->)?\s+<a [^>]*>the notice<\/a>\.$/, 'the banner ends by saying it is not Google and linking to the notice');
    // Both links open in a new tab and cannot reach back to the page: the same-tab form would leave the offline demo.
    const links = [...words.matchAll(/<a ([^>]*)>/g)].map((link) => link[1] as string);
    assert.equal(links.length, 2, 'the banner has the setup link and the notice link');
    // An attribute name must start the attribute: data-target="_blank" or data-href must not stand in for the real one.
    assert.match(links[0] as string, /(?:^|\s)href="https:\/\/github\.com\/stiltet\/star-exam-companion#full-local-setup"/, 'the first link is the setup guide');
    assert.match(links[1] as string, /(?:^|\s)href="https:\/\/github\.com\/stiltet\/star-exam-companion\/blob\/main\/NOTICE"/, 'the second link is the notice');
    for (const link of links) {
      assert.match(link, /(?:^|\s)target="_blank"/, 'the banner link opens in a new tab');
      assert.match(link, /(?:^|\s)rel="noopener noreferrer"/, 'the banner link cannot reach back to the demo');
    }
    assert.doesNotMatch(home, /href="\/favicon\.png"/);
    assert.match(home, /rel="manifest" href="\/demo-test\/manifest\.webmanifest"/, 'Android installs from the manifest');
    const manifest = JSON.parse(readFileSync(path.join(out, 'manifest.webmanifest'), 'utf8'));
    assert.equal(manifest.start_url, '/demo-test/');
    assert.equal(manifest.scope, '/demo-test/');
    assert.ok(manifest.icons.every((icon: { src: string }) => icon.src.startsWith('/demo-test/')), 'icons carry the base path');

    // The three features that need the local install say so, instead of running.
    for (const page of ['voice', 'read', 'progress']) {
      assert.match(readFileSync(path.join(out, page, 'index.html'), 'utf8'), /runs on your computer/, page);
    }
    // The demo cannot read private copies, so its Read page for the second exam says Unfinished, rendered, not just exam metadata.
    const staticRead = readFileSync(path.join(out, 'agentic-architect', 'read', 'index.html'), 'utf8');
    assert.match(staticRead, /role="status"[^>]*>Unfinished: Read Aloud reads the eight courses of the learning path from private copies/);
    assert.match(staticRead, /runs on your computer/);
    // The demo's Practice page announces its messages to a screen reader, as the real page does.
    assert.match(readFileSync(path.join(out, 'practice', 'index.html'), 'utf8'), /role="status"[^>]*>Loading questions/);
    // What a static host can serve is there; what needs a server is not.
    for (const page of ['practice', 'exam', 'flashcards', 'glossary', 'about', 'study/fundamentals']) {
      assert.ok(existsSync(path.join(out, page, 'index.html')), page);
    }
    for (const gone of ['api', 'sw.js', 'read/night']) {
      assert.equal(existsSync(path.join(out, gone)), false, gone);
    }
    // Read Aloud is only its panel: no course or reading page may leak into the export.
    const readFolders = readdirSync(path.join(out, 'read'), { withFileTypes: true }).filter((entry) => entry.isDirectory());
    assert.deepEqual(readFolders.map((entry) => entry.name), []);
    assert.equal(
      filesUnder(out).some((file) => readFileSync(file).includes(Buffer.from(privateText))),
      false,
      'private reading text must not appear in the static build',
    );
    // The private exam is neither a page of the demo nor in its exam list, and none of its text is in any file.
    assert.equal(existsSync(path.join(out, 'private-notes')), false, 'the private exam has no demo pages');
    assert.equal(
      filesUnder(out).some((file) => /private-notes|Quartz basics|only the private exam holds/.test(readFileSync(file, 'latin1'))),
      false,
      'a private exam must not appear in the static build',
    );

    // Every link, script and image on every page is under the base path, so none 404 on Pages.
    for (const file of htmlFiles(out)) {
      for (const [, url] of readFileSync(file, 'utf8').matchAll(/(?:href|src)="(\/[^"]*)"/g)) {
        assert.ok(url!.startsWith('/demo-test/') || url!.startsWith('//'), `${path.relative(out, file)} points at ${url}, outside the base path`);
      }
    }

    // Every other exam is its own copy of the demo under <base>/<exam id>/, and each copy links them all.
    const other = path.join(out, 'agentic-architect');
    assert.ok(existsSync(path.join(other, 'index.html')), 'the second exam has its own demo');
    const otherHome = readFileSync(path.join(other, 'index.html'), 'utf8');
    assert.match(otherHome, /PROFESSIONAL AGENTIC ARCHITECT/);
    assert.match(otherHome, /href="\/demo-test\/agentic-architect\/favicon\.png"/, 'the second exam carries its own base path');
    // components/demo-exams.tsx uses components/atoms/page-link.tsx for each exam choice.
    for (const page of [home, otherHome]) {
      assert.match(page, /href="\/demo-test\/"[^>]*>Generative AI Leader</, 'the default exam is linked at the root');
      assert.match(page, /href="\/demo-test\/agentic-architect\/"[^>]*>Professional Agentic Architect</, 'the other exam is linked under its name');
    }
    assert.match(home, /href="\/demo-test\/"[^>]*aria-current="page"[^>]*>Generative AI Leader</);
    assert.match(otherHome, /href="\/demo-test\/agentic-architect\/"[^>]*aria-current="page"[^>]*>Professional Agentic Architect</);

    // The default exam is the one the script serves at the root.
    const scriptDefault = /^DEFAULT_EXAM="([^"]+)"/m.exec(readFileSync(path.join(root, 'scripts/build-pages.sh'), 'utf8'));
    assert.ok(scriptDefault, 'scripts/build-pages.sh sets DEFAULT_EXAM="..." on a line of its own');
    const defaultExam = scriptDefault[1]!;
    // The script's copy must be the app's own default exam, the one quiz/lib/scope.ts serves at the root.
    const appDefault = /export const DEFAULT_EXAM = "([^"]+)"/.exec(readFileSync(path.join(root, 'quiz/lib/scope.ts'), 'utf8'));
    assert.ok(appDefault, 'quiz/lib/scope.ts exports DEFAULT_EXAM');
    assert.equal(defaultExam, appDefault[1], 'the demo builds the exam the app serves by default at the root');
    // Every exam under exams/ is exported under its own folder with its own base path, and the default exam's home links it.
    const examIds = readdirSync(path.join(root, 'exams'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && existsSync(path.join(root, 'exams', entry.name, 'exam.json')))
      .map((entry) => entry.name);
    assert.ok(examIds.length >= 3, 'the demo has at least its three exams');
    for (const id of examIds.filter((name) => name !== defaultExam)) {
      const examHome = path.join(out, id, 'index.html');
      assert.ok(existsSync(examHome), `${id} has its own demo`);
      assert.match(readFileSync(examHome, 'utf8'), new RegExp(`href="/demo-test/${id}/favicon\\.png"`), `${id} carries its own base path`);
      assert.match(home, new RegExp(`href="/demo-test/${id}/"`), `the default exam's home links ${id}`);
    }

    // The folder that was there before the build was its own output, so it was replaced, not refused.
    assert.equal(existsSync(path.join(out, 'stale.txt')), false, 'the earlier output is replaced');
  },
);
