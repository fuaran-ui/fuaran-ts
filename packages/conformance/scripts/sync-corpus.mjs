// ============================================================================
//  Sync — or CHECK, or DECLARE — the bundled corpus snapshot against the
//  authoritative wire-format corpus.
//
//  The authoritative corpus lives beside this repo at ../wire-format-fixtures
//  (its own repo, cloned into the canonical side-by-side layout). This script
//  clean-copies the certification payload set into this package's corpus/
//  directory; the authority's conformance/ tooling subdirectory and its other
//  non-certification material are intentionally NOT copied (they are the
//  in-house cross-host gate, not part of the published kit).
//
//    node scripts/sync-corpus.mjs                   # write the snapshot (after a regen);
//                                                   #   nothing, when no bundled file changed
//    node scripts/sync-corpus.mjs --stamp           # the same, and always record the
//                                                   #   authority's HEAD (before a release)
//    node scripts/sync-corpus.mjs --check           # report byte drift, write nothing
//    node scripts/sync-corpus.mjs --check-distance  # report how far behind the authority
//    node scripts/sync-corpus.mjs --check-distance --remote
//                                                   # ... as the authority's remote `main` is NOW
//    node scripts/sync-corpus.mjs --declare         # (re)write this snapshot's records
//                                                   #   into the authority's copies.json
//    node scripts/sync-corpus.mjs --help            # print the usage, do nothing
//
//  An argument it does not know is refused, exit 1, before anything is read or
//  written: the bare command REPLACES the snapshot, so a mistyped flag must not
//  fall through to it.
//
//  --check is the guard: it NAMES every drifted, missing and extra file.
//  test/corpus-sync.test.ts runs exactly this mode, so the gate and the CLI
//  share one implementation and cannot disagree.
//
//  WHICH FILES ARE THE PAYLOAD is derived from the authority's manifest.json,
//  never from a hardcoded directory list. manifest.json is the authoritative
//  enumeration of the corpus, so a NEW fixture family — a new `kind` writing
//  into a new directory — is picked up here automatically. A hardcoded list
//  would silently neither copy nor check it: the same forward-coupling gap
//  (WIRE_FORMAT.md §11) that this guard exists to close, one level further
//  down.
//
//  ---- the provenance sentinel -------------------------------------------
//
//  corpus/snapshot.json records the authority commit the snapshot was taken
//  from:
//
//    {"authorityCommit": "<40 lowercase hex>", "kind": "corpusSnapshot"}
//
//  A SYNC WRITES ONLY WHAT CHANGED. When the snapshot already holds exactly the
//  authority's files, byte for byte, the sync leaves snapshot.json alone: an
//  authority commit that touches no bundled file (a spec-document edit, the
//  copies.json registry) then makes no commit here. The recorded commit is
//  therefore the last one a bundled file was taken from, or the last one
//  stamped, and it can be behind the authority's HEAD while every file is
//  current. The pin is rewritten all the same when it does not stand: when it is
//  missing, null or malformed, or names a commit the authority cannot resolve or
//  no longer descends from.
//
//  --stamp syncs and ALWAYS records the authority's HEAD. A release runs it,
//  because a release is refused unless the snapshot names the specification's
//  current commit. It refuses, exit 1, an authority whose HEAD cannot be read.
//
//  The shape is the Python host's, byte for byte — two-space indent, sorted
//  keys, a trailing newline, no platform newline translation — so the two
//  bundled snapshots answer "behind by N" the same way and a reader comparing
//  them is comparing the same thing. It lives at the snapshot ROOT, outside
//  every family directory, so the file-set comparison below never sees it and
//  needs no exclusion.
//
//  A distance is not a byte comparison and neither substitutes for the other.
//  The byte check says WHICH files differ; the sentinel says HOW FAR the
//  snapshot is behind, which a checkout holding only the snapshot can still
//  read — and which stays answerable on a machine that has no authority clone
//  to compare bytes against at all.
//
//  --check-distance answers the second question, on the Python host's exit
//  contract exactly:
//
//    0 — the snapshot records the authority's current HEAD
//    2 — the snapshot is BEHIND (or otherwise differs from) the authority
//    1 — the check could not be MADE (no authority beside this checkout, the
//        authority is not a git clone, or the snapshot carries no sentinel)
//
//  The 1 and 2 cases are kept apart deliberately. A check that reported drift
//  it had not measured would be the same vacuous green this guard exists to
//  prevent, read backwards. Both are non-zero, so a gate that refuses on any
//  non-zero refuses both; only the wording distinguishes them.
//
//  --check-distance --remote asks the authority's REMOTE instead of the clone
//  (Phase 2238), on the same exit contract. The local question is only as
//  current as the last pull on the machine asking: a snapshot that matches a
//  clone one commit behind its remote reads "in sync" while the specification
//  has moved on, which is how a release gets tagged behind the corpus.
//  `--remote` resolves `main` with `git ls-remote` - it fetches nothing and
//  writes nothing - on the clone's `origin` when a clone is present, else on
//  the specification's published URL (SPECIFICATION_URL below), so it needs no
//  clone and runs where none exists (the publish workflow). 1 means the remote
//  could not be asked (offline, no such remote, no `main` there) and is kept
//  apart from 2, as the local check keeps them apart. It is a RELEASE-path
//  question: run it before tagging (`pnpm run release-check`) and in the
//  publish workflow, never per PR.
//
//  IT IS A SEPARATE FLAG, and that is a decision rather than an oversight.
//  --check is what test/corpus-sync.test.ts runs, so whatever --check refuses
//  is what reddens this repo's build. The authority is a REPOSITORY, not just a
//  payload: a commit to it that touches no bundled fixture — the copies.json
//  this very phase added, a spec-document edit, a sibling family this host does
//  not bundle — moves HEAD and changes nothing anyone here needs to re-sync.
//  Folding the distance into --check turned exactly that into a red build, on
//  the first run of this gate after the copies.json commit landed. So the
//  distance is a release-path and sweep question (where a conservative "the
//  authority moved, sync and stamp to be sure" is the right answer, and is what
//  the Python host's release gate does with it), never a per-PR one. The remedy
//  it names is --stamp, since the bare sync writes nothing over files that
//  match. --check still PRINTS the distance as an advisory line, because a
//  reader of a byte report wants it; it just does not decide the exit.
//
//  ---- the estate declaration --------------------------------------------
//
//  --declare (re)writes this snapshot's per-file records into the authority's
//  own copies.json, the estate's generated-cross-repo-copy registry that
//  `roadmapctl copies <workspace-root>` projects on every sweep. The record
//  set is derived from the same payload list the sync copies, so the
//  declaration cannot drift from what is actually bundled — a hand-kept list
//  would be exactly the hand-kept copy the registry exists to remove.
//
//  The Python host declares into the SAME file, so this step MERGES: it
//  replaces only the records whose copy lives under this snapshot, and leaves
//  every other producer-declared record untouched. Both writers emit the same
//  byte formatting, so whichever runs second does not re-churn the other's
//  rows.
//
//  THE CONSUMER PREFIX NAMES THE REPOSITORY, NOT THE CHECKOUT (Phase 1802).
//  A record's consumer path is workspace-relative, and it used to be derived
//  from this snapshot's absolute path. Run from a git worktree, that path is
//  the worktree's, so the step declared the worktree as the estate copy and
//  exited 0. The prefix is now the repository's PRIMARY checkout as the estate
//  places it (the parent of git's common dir, which a worktree shares with the
//  checkout it was cut from) plus the snapshot's path inside the repository -
//  so a worktree and a full checkout write byte-identical records. Where that
//  identity cannot be established (git cannot name the repository, the
//  repository has no working-tree `.git` to hang a checkout on, or its primary
//  checkout does not sit in the canonical side-by-side layout beside the
//  corpus) the step REFUSES, exit 1, naming which — it never writes a guess.
//
//  ---- the corpus root --------------------------------------------------
//
//  FUARAN_WIRE_FIXTURES names the corpus root for every mode, on the contract
//  the estate's other hosts honour: set and non-empty, it must name a corpus
//  (a manifest.json under it) or the run is REFUSED, exit 1 — never ignored.
//  Falling back would reach ../wire-format-fixtures, which from a worktree is
//  the SHARED primary clone: the very clone the override exists to leave alone.
//  Unset, the canonical sibling clone is the authority, as before.
// ============================================================================

import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CORPUS_ROOT_ENV, resolveCorpusRoot } from '../../../dev-scripts/corpus-root.mjs';

const here = dirname(fileURLToPath(import.meta.url));
// The long-name real path: git reports long names, and a relative() between a
// short (8.3) and a long spelling of one directory would escape with `..`.
const packageRoot = realpathSync.native(join(here, '..'));
const snapshot = join(packageRoot, 'corpus');

/** The corpus root: FUARAN_WIRE_FIXTURES, else the sibling clone - resolved by
 *  the repository's one resolver (`dev-scripts/corpus-root.mjs`).
 *  A named root holding no corpus is refused, exit 1, never ignored. With
 *  `--check-distance --remote` an ABSENT sibling clone is not an error: the
 *  remote is asked directly, so the root is `null`. */
const resolveAuthority = () => {
  try {
    const { root, source } = resolveCorpusRoot();
    if (remoteDistance && source === 'sibling' && !existsSync(join(root, 'manifest.json')))
      return null;
    return root;
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
};

const USAGE = `Usage: node scripts/sync-corpus.mjs [mode]

  (no mode)                  replace the bundled corpus snapshot with the authority's;
                             write nothing when no bundled file changed
  --stamp                    the same, and always record the authority's HEAD (before a release)
  --check                    report byte drift; write nothing
  --check-distance           report how far the snapshot is behind the authority; write nothing
  --check-distance --remote  the same, against the authority's remote main
  --declare                  write this snapshot's records into the authority's copies.json
  --help                     print this and exit`;
const KNOWN_ARGS = ['--stamp', '--check', '--check-distance', '--remote', '--declare', '--help'];

// `pnpm run <script> -- --check` hands the bare `--` through.
const args = process.argv.slice(2).filter((a) => a !== '--');

const unknownArgs = args.filter((a) => !KNOWN_ARGS.includes(a));
if (unknownArgs.length > 0) {
  console.error(`Unknown argument: ${unknownArgs.join(' ')}\n\n${USAGE}`);
  process.exit(1);
}
if (args.includes('--help')) {
  console.log(USAGE);
  process.exit(0);
}

const checkOnly = args.includes('--check');
const distanceOnly = args.includes('--check-distance');
const declareOnly = args.includes('--declare');
const stamp = args.includes('--stamp');
const remoteDistance = distanceOnly && args.includes('--remote');

if (stamp && (checkOnly || distanceOnly || declareOnly)) {
  console.error(`--stamp writes the snapshot, so it takes no other mode.\n\n${USAGE}`);
  process.exit(1);
}

if (args.includes('--remote') && !distanceOnly) {
  console.error(
    '--remote only qualifies --check-distance: node scripts/sync-corpus.mjs --check-distance --remote',
  );
  process.exit(1);
}

const authority = resolveAuthority();
const sentinel = join(snapshot, 'snapshot.json');

const SENTINEL_KIND = 'corpusSnapshot';
const SHA_RE = /^[0-9a-f]{40}$/;
/** Where `--check-distance --remote` asks when no clone is present to name its own
 *  `origin`: the specification repository, public, from which every host's corpus
 *  snapshot is taken. The branch is the one a release is cut against. */
const SPECIFICATION_URL = 'https://github.com/fuaran-ui/fuaran-ui-specification.git';
const REMOTE_BRANCH = 'main';
const RESYNC_COMMAND = 'pnpm --filter @fuaran-ui/conformance sync-corpus';
/** What a release runs, and the remedy for a recorded commit that is behind. */
const STAMP_COMMAND = `${RESYNC_COMMAND} --stamp`;
/** Workspace-root-relative, matching the `regen` clause the sweep quotes verbatim. */
const REGEN_COMMAND = `cd Fuaran/Fuaran-UI/fuaran-ts; ${RESYNC_COMMAND}`;

if (authority !== null && !existsSync(join(authority, 'manifest.json'))) {
  console.error(
    `Authoritative corpus not found at ${authority}\n` +
      `This script requires the canonical workspace layout (the wire-format ` +
      `fixtures corpus as a sibling of this fuaran-ts checkout), or ` +
      `${CORPUS_ROOT_ENV} naming the corpus root.`,
  );
  process.exit(1);
}

/** Self-enumerated corpus families (§27.7) this host covers and bundles beside
 *  the root manifest's families. Checked conditionally so minimal sandboxes
 *  without the family keep working unchanged. */
const SELF_ENUMERATED_BUNDLED = ['markdown-streaming', 'page-document'];

/** The top-level fixture directories the manifest actually references, plus
 *  any covered self-enumerated family present in `root`. */
const payloadDirs = (root) => {
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8'));
  const dirs = new Set();
  for (const fixture of manifest.fixtures ?? [])
    for (const value of Object.values(fixture))
      if (typeof value === 'string' && value.endsWith('.json') && value.includes('/'))
        dirs.add(value.split('/')[0]);
  for (const extra of SELF_ENUMERATED_BUNDLED)
    if (existsSync(join(root, extra, 'manifest.json'))) dirs.add(extra);
  return [...dirs].sort();
};

/** Every certification file under `root`, relative and sorted. Directories are
 *  copied wholesale, so the comparison covers companion files a fixture entry
 *  does not name directly. A directory absent from `root` contributes nothing —
 *  the caller's set difference reports it, rather than an ENOENT crash. */
const certificationFiles = (root, dirs) => {
  const files = ['manifest.json', 'schema.json'].filter((f) => existsSync(join(root, f)));
  for (const dir of dirs) {
    if (!existsSync(join(root, dir))) continue;
    for (const entry of readdirSync(join(root, dir))) files.push(`${dir}/${entry}`);
  }
  return files.sort();
};

// ---- the provenance sentinel ----------------------------------------------

/** Run a read-only git command in `repo`; `null` when it cannot answer.
 *
 *  Every failure mode folds into `null` on purpose — no git on PATH, the
 *  directory not being a clone, a shallow checkout that cannot resolve a
 *  commit. The callers turn `null` into "I could not measure this" rather than
 *  into a number, because a fabricated distance is worse than an absent one. */
const git = (repo, ...args) => {
  const r = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8', timeout: 60_000 });
  if (r.error || r.status !== 0 || typeof r.stdout !== 'string') return null;
  return r.stdout.trim();
};

/** The authority clone's HEAD commit, or `null` when it cannot be read. */
const authorityHead = () => {
  const sha = git(authority, 'rev-parse', 'HEAD');
  return sha && SHA_RE.test(sha) ? sha : null;
};

/** The authority commit the committed snapshot records, if it records one. */
const recordedCommit = () => {
  let payload;
  try {
    payload = JSON.parse(readFileSync(sentinel, 'utf8'));
  } catch {
    return null;
  }
  if (typeof payload !== 'object' || payload === null) return null;
  const sha = payload.authorityCommit;
  return typeof sha === 'string' && SHA_RE.test(sha) ? sha : null;
};

/** How many authority commits land after `sha`; `null` when the clone cannot
 *  answer — most commonly a shallow checkout, which holds HEAD but not the
 *  commit the snapshot names. The check then says the distance is unknown
 *  rather than guessing at it. */
const commitsBehind = (sha, tip = 'HEAD') => {
  if (authority === null) return null;
  const count = git(authority, 'rev-list', '--count', `${sha}..${tip}`);
  return count !== null && /^\d+$/.test(count) ? Number(count) : null;
};

/** The URL to ask: the clone's own `origin` when there is a clone to read it from,
 *  else the published specification URL. */
const remoteUrl = () =>
  (authority !== null ? git(authority, 'remote', 'get-url', 'origin') : null) || SPECIFICATION_URL;

/** The commit `main` points at on the authority's remote RIGHT NOW, or `null`.
 *
 *  `git ls-remote` asks the remote and writes nothing - no fetch, no ref update -
 *  so it is safe against a clone this checkout must not modify, and it answers
 *  whether or not any clone has ever fetched `main`. `null` covers every way of
 *  not getting an answer (offline, no such remote, no `main` there, a prompt
 *  that cannot be answered); the caller reports it UNMEASURED, never as drift. */
const remoteHead = (url) => {
  const r = spawnSync('git', ['ls-remote', url, `refs/heads/${REMOTE_BRANCH}`], {
    encoding: 'utf8',
    timeout: 60_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  });
  if (r.error || r.status !== 0 || typeof r.stdout !== 'string') return null;
  const sha = r.stdout.trim().split(/\s+/)[0] ?? '';
  return SHA_RE.test(sha) ? sha : null;
};

/** Whether the recorded commit may stay: snapshot.json is exactly what
 *  `writeSentinel` writes for a commit the authority's HEAD descends from (or is).
 *  A missing, null or malformed pin fails, and so does one naming a commit the
 *  clone cannot resolve or whose history was rewritten away. */
const pinStands = () => {
  const sha = recordedCommit();
  return (
    sha !== null &&
    readFileSync(sentinel, 'utf8').replace(/\r\n/g, '\n') === sentinelText(sha) &&
    git(authority, 'merge-base', '--is-ancestor', sha, 'HEAD') !== null
  );
};

/** The bytes of snapshot.json recording `head`. Keys in sorted order
 *  (authorityCommit, kind) and an explicit "\n": the Python host writes
 *  json.dumps(..., indent=2, sort_keys=True) + "\n" with newline="" — no platform
 *  translation — and these bytes must match. */
const sentinelText = (head) =>
  `${JSON.stringify({ authorityCommit: head, kind: SENTINEL_KIND }, null, 2)}\n`;

/** Record the authority commit this snapshot was taken from.
 *
 *  A clone whose HEAD cannot be read records `null` rather than nothing: the
 *  snapshot is still a valid corpus, and --check then reports honestly that it
 *  cannot tell how old it is. Silently omitting the field would make an
 *  unmeasurable snapshot indistinguishable from a fresh one. */
const writeSentinel = (head) => {
  writeFileSync(sentinel, sentinelText(head), 'utf8');
};

// ---- the estate declaration ------------------------------------------------

const posix = (p) => p.split('\\').join('/');

/** Stop the declare step, naming why the prefix cannot be established. */
const refuseDeclare = (why) => {
  console.error(
    `Cannot declare: ${why}\n` +
      `The estate copy registry addresses a consumer by the repository's workspace-relative\n` +
      `path, and this step refuses rather than write one it cannot establish.`,
  );
  process.exit(1);
};

/** The consumer prefix — the repository as the estate knows it, plus this
 *  snapshot's path inside it — derived from git's view of the repository, never
 *  from the checkout's own absolute path (see the header: a worktree and a full
 *  checkout must declare the same records). */
const consumerPrefix = () => {
  const toplevel = git(packageRoot, 'rev-parse', '--show-toplevel');
  const commonDir = git(packageRoot, 'rev-parse', '--path-format=absolute', '--git-common-dir');
  if (!toplevel || !commonDir)
    refuseDeclare(
      `git cannot name the repository holding ${packageRoot} (not a clone, or no git on PATH).`,
    );

  const common = realpathSync.native(resolve(commonDir));
  if (basename(common) !== '.git')
    refuseDeclare(
      `the repository's git directory ${common} is not a checkout's .git, so there is no ` +
        `checkout to name it by (a bare repository, or a separated git dir).`,
    );

  // A worktree's common dir is the .git of the checkout it was cut from, so this
  // is the PRIMARY checkout whichever of the two is running.
  const checkout = dirname(common);
  const inRepo = posix(relative(realpathSync.native(resolve(toplevel)), snapshot));
  if (inRepo === '' || inRepo.startsWith('..') || isAbsolute(inRepo))
    refuseDeclare(
      `the snapshot at ${snapshot} does not sit inside its repository's toplevel ${toplevel}.`,
    );

  if (!existsSync(join(dirname(checkout), 'wire-format-fixtures', 'manifest.json')))
    refuseDeclare(
      `the repository's primary checkout ${checkout} does not sit in the canonical side-by-side ` +
        `layout (no wire-format-fixtures corpus beside it), so its workspace-relative path is unknown.`,
    );

  // The workspace root: three levels above a checkout in the canonical layout
  // (<workspace>/Fuaran/Fuaran-UI/<repo>). `roadmapctl copies` resolves every
  // consumer path against it.
  const repoPath = posix(relative(resolve(checkout, '..', '..', '..'), checkout));
  return `${repoPath}/${inRepo}`;
};
const copiesManifest = authority === null ? null : join(authority, 'copies.json');

/** JSON carries no comment syntax, so the header note the registry's readers
 *  need is a field. `roadmapctl copies` reads `kind`, `producer` and `records`
 *  and ignores anything else, so this rides along unmolested. It is seeded once
 *  and then preserved verbatim by both writers, so editing it by hand survives
 *  the next declare. */
const DEFAULT_NOTE =
  'GENERATED — do not hand-edit the records. Each bundled-corpus record is (re)written by ' +
  'the host that bundles the snapshot: fuaran-ts via `pnpm --filter @fuaran-ui/conformance ' +
  'declare-corpus`, fuaran-py via `python conformance/sync_corpus.py --declare`. Each writer ' +
  'replaces only the records whose copy lives under its own snapshot, so the two co-own this ' +
  'file without clobbering each other. fuaran-go and fuaran-rs are DELIBERATELY UNDECLARED: ' +
  'they bundle no snapshot and read this corpus directly from the workspace (their CI checks ' +
  'it out to ../wire-format-fixtures), so there is no copy of it that can go stale.';

const declare = () => {
  const dirs = payloadDirs(authority);
  const files = certificationFiles(authority, dirs);

  const prefix = consumerPrefix();

  // One record per COPY, not per source. A source bundled by two hosts is two
  // records, because a record carries exactly one `regen` clause and the two
  // hosts are re-synced by different commands — the sweep must be able to quote
  // the right one at whoever is reading it.
  const mine = files.map((rel) => ({
    source: rel,
    consumers: [`${prefix}/${rel}`],
    check: 'fingerprint',
    regen: REGEN_COMMAND,
  }));

  // Merge: keep every record that is not about a copy under THIS snapshot.
  let existing = [];
  let note = '';
  if (existsSync(copiesManifest)) {
    const parsed = JSON.parse(readFileSync(copiesManifest, 'utf8'));
    if (parsed.kind !== 'copies')
      throw new Error(`${copiesManifest} exists but is not a "kind": "copies" manifest`);
    note = typeof parsed.note === 'string' ? parsed.note : '';
    existing = (parsed.records ?? []).filter(
      (r) => !(r.consumers ?? []).some((c) => c.startsWith(`${prefix}/`)),
    );
  }

  const records = [...existing, ...mine].sort(
    (a, b) =>
      a.source.localeCompare(b.source) ||
      (a.consumers[0] ?? '').localeCompare(b.consumers[0] ?? ''),
  );

  writeFileSync(
    copiesManifest,
    `${JSON.stringify(
      {
        kind: 'copies',
        producer: 'wire-format-fixtures',
        note: note || DEFAULT_NOTE,
        records,
      },
      null,
      2,
    )}\n`,
    'utf8',
  );

  console.log(
    `Declared ${mine.length} bundled snapshot file(s) as estate copies in ${copiesManifest}\n` +
      `  consumer prefix: ${prefix}\n` +
      `  total records now: ${records.length}`,
  );
  process.exit(0);
};

// ---- the distance measurement ----------------------------------------------
//
// How far behind the authority the committed snapshot is, per its sentinel.
// Returns the state alongside the line, so the caller decides what a distance
// COSTS — --check-distance exits on it, --check merely reports it.

const measureDistance = () => {
  const snapshotSha = recordedCommit();
  // What the snapshot is measured against: the authority remote's `main` as it is
  // NOW (--remote), or the clone's HEAD.
  const url = remoteDistance ? remoteUrl() : null;
  const head = remoteDistance ? remoteHead(url) : authorityHead();
  const subject = remoteDistance ? `the remote's ${REMOTE_BRANCH}` : 'HEAD';

  if (snapshotSha === null)
    return {
      state: 'unmeasured',
      line:
        `corpus distance UNMEASURED: the snapshot at ${snapshot} records no authority commit ` +
        `(expected snapshot.json to carry a 40-character authorityCommit) — ` +
        `re-sync to record one: ${RESYNC_COMMAND}`,
    };

  if (head === null)
    return {
      state: 'unmeasured',
      line: remoteDistance
        ? `corpus distance UNMEASURED: cannot read ${subject} at ${url} ` +
          `(offline, no such remote, or no ${REMOTE_BRANCH} branch there)`
        : `corpus distance UNMEASURED: cannot read HEAD of the authority at ${authority} ` +
          `(not a git clone, or git is unavailable)`,
    };

  if (snapshotSha === head)
    return {
      state: 'sync',
      line: `corpus snapshot records the authority's current ${subject} (${head})`,
    };

  const behind = commitsBehind(snapshotSha, remoteDistance ? head : 'HEAD');
  const headline =
    behind === null
      ? 'snapshot behind authority by an unknown number of commits'
      : behind === 0
        ? // HEAD is not a descendant of the recorded commit: the authority's
          // history was rewritten, or the snapshot came off another branch. Not
          // "behind", and calling it that would be a guess.
          'snapshot does not match the authority and is not behind it (rewritten history, or another branch)'
        : `snapshot behind authority by ${behind} commit${behind === 1 ? '' : 's'}`;

  return {
    state: 'behind',
    line:
      `${headline} (authority ${head}, snapshot ${snapshotSha})\n` +
      `before a release, ${remoteDistance ? 'pull the specification clone, then ' : ''}` +
      `sync, record its commit and commit the snapshot: ${STAMP_COMMAND}`,
  };
};

// ---- dispatch --------------------------------------------------------------

const dirs = authority === null ? [] : payloadDirs(authority);

if (declareOnly) declare();

if (distanceOnly) {
  const { state, line } = measureDistance();
  if (state === 'sync') {
    console.log(line);
    process.exit(0);
  }
  console.error(line);
  process.exit(state === 'behind' ? 2 : 1);
}

/** Whether the snapshot already holds exactly the authority's files, byte for byte.
 *  The snapshot is walked whole, so a family the authority has retired counts as a
 *  difference and the sync removes it. */
const payloadCurrent = (expected) => {
  if (!existsSync(snapshot)) return false;
  const held = new Set(
    readdirSync(snapshot, { recursive: true })
      .map(posix)
      .filter((f) => f !== 'snapshot.json' && statSync(join(snapshot, f)).isFile()),
  );
  return (
    held.size === expected.length &&
    expected.every(
      (f) =>
        held.has(f) && readFileSync(join(authority, f)).equals(readFileSync(join(snapshot, f))),
    )
  );
};

if (!checkOnly) {
  const files = certificationFiles(authority, dirs);
  const authorityCommit = authorityHead();

  if (stamp && authorityCommit === null) {
    console.error(
      `Cannot stamp: the authority at ${authority} has no commit to record ` +
        `(not a git clone, or git is unavailable). Nothing was written.`,
    );
    process.exit(1);
  }

  const current = payloadCurrent(files);
  if (current && !stamp && pinStands()) {
    const recorded = recordedCommit();
    console.log(
      `Corpus snapshot already holds the authority's files; nothing written ` +
        `(authority commit ${recorded}).` +
        (recorded === authorityCommit
          ? ''
          : `\nThe authority's HEAD is ${authorityCommit}. Before a release, record it: ${STAMP_COMMAND}`),
    );
    process.exit(0);
  }

  if (!current) {
    rmSync(snapshot, { recursive: true, force: true });
    mkdirSync(snapshot, { recursive: true });
    for (const rel of files) {
      mkdirSync(dirname(join(snapshot, rel)), { recursive: true });
      copyFileSync(join(authority, rel), join(snapshot, rel));
    }
  }

  writeSentinel(authorityCommit);

  console.log(
    `Corpus snapshot synced: ${authority} → ${snapshot}\n` +
      `  families: ${dirs.join(', ')}\n` +
      `  authority commit: ${authorityCommit ?? 'unknown'}`,
  );
  process.exit(0);
}

// ---- check mode -----------------------------------------------------------

const expected = certificationFiles(authority, dirs);
const actual = new Set(certificationFiles(snapshot, dirs));

const missing = expected.filter((f) => !actual.has(f));
const extra = [...actual].filter((f) => !expected.includes(f)).sort();

// Content drift and line-ending drift are reported separately. Both repos pin
// `* text=auto eol=lf`, so a COMMITTED file is LF on both sides and this split
// never fires from a clean checkout — but the corpus generator writes the
// platform newline, so a freshly regenerated authority working tree can be CRLF
// while the snapshot is still the LF a checkout produced. Lumping that in with
// content drift would report all ~300 files as changed when nothing was, which
// is how a guard gets ignored. The fix is the same sync either way.
const stripCr = (buf) => Buffer.from(buf.toString('binary').replace(/\r\n/g, '\n'), 'binary');
const differing = expected
  .filter((f) => actual.has(f))
  .map((f) => ({
    f,
    a: readFileSync(join(authority, f)),
    s: readFileSync(join(snapshot, f)),
  }))
  .filter(({ a, s }) => !a.equals(s));

const eolOnly = differing.filter(({ a, s }) => stripCr(a).equals(stripCr(s))).map(({ f }) => f);
const drifted = differing.filter(({ a, s }) => !stripCr(a).equals(stripCr(s))).map(({ f }) => f);

const bytesDrifted =
  missing.length > 0 || extra.length > 0 || drifted.length > 0 || eolOnly.length > 0;

// The distance rides along as an ADVISORY line — reported, never fatal here.
// See the header: a corpus-repo commit touching no bundled fixture moves HEAD
// and needs no re-sync, so it must not redden this repo's build. Ask
// --check-distance when you want it to decide something.
const { line: distanceLine } = measureDistance();

if (!bytesDrifted) {
  console.log(
    `Corpus snapshot is in sync with the authority (${expected.length} files; ` +
      `families: ${dirs.join(', ')}).\n${distanceLine}`,
  );
  process.exit(0);
}

const report = (label, files) =>
  files.length ? `\n  ${label} (${files.length}):\n${files.map((f) => `    ${f}`).join('\n')}` : '';

console.error(
  `Bundled corpus snapshot has DRIFTED from the authoritative corpus.\n` +
    `  authority: ${authority}\n` +
    `  snapshot:  ${snapshot}` +
    report('missing from the snapshot', missing) +
    report('present in the snapshot but not the authority', extra) +
    report('present in both but not byte-identical', drifted) +
    report('identical content, different line endings', eolOnly) +
    `\n\nFix: re-run the sync from this package —\n` +
    `  ${RESYNC_COMMAND}\n` +
    `then commit the snapshot alongside the corpus regeneration that caused it.\n` +
    distanceLine,
);

process.exit(1);
