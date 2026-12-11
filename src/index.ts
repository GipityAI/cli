#!/usr/bin/env node
import { Command, Help, Option } from 'commander';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { setApiBaseOverride, setEnvOption, applyEnvOverride, getConfig, getProjectRoot } from './config.js';
import { refreshExistingPrimers } from './setup.js';
import { setAutoConfirm } from './utils.js';
import { installOutputFrame } from './helpers/output.js';
import { installNetworking } from './net.js';
import { GIPITY_TAGLINE } from './knowledge.js';
import { getAuth, sessionExpired } from './auth.js';
import { loginCommand } from './commands/login.js';
import { logoutCommand } from './commands/logout.js';
import { tokenCommand } from './commands/token.js';
import { keyCommand } from './commands/key.js';
import { mcpCommand } from './commands/mcp.js';
import { initCommand } from './commands/init.js';
import { statusCommand } from './commands/status.js';
import { syncCommand } from './commands/sync.js';
import { pushCommand } from './commands/push.js';
import { uploadCommand } from './commands/upload.js';
import { deployCommand } from './commands/deploy.js';
import { envCommand } from './commands/env.js';
import { dbCommand } from './commands/db.js';
import { memoryCommand } from './commands/memory.js';
import { sandboxCommand } from './commands/sandbox.js';
import { projectCommand } from './commands/project.js';
import { workflowCommand } from './commands/workflow.js';
import { creditsCommand } from './commands/credits.js';
import { accountCommand } from './commands/account.js';
import { fileCommand } from './commands/file.js';
import { storageCommand } from './commands/storage.js';
import { buildCommand, claudeCommand } from './commands/build.js';
import { addCommand } from './commands/add.js';
import { brandCommand } from './commands/brand.js';
import { removeCommand } from './commands/remove.js';
import { saveCommand } from './commands/save.js';
import { loadCommand } from './commands/load.js';
import { logsCommand } from './commands/logs.js';
import { pageCommand } from './commands/page.js';
import { recordsCommand } from './commands/records.js';
import { fnCommand } from './commands/fn.js';
import { serviceCommand } from './commands/service.js';
import { secretsCommand } from './commands/secrets.js';
import { notifyCommand } from './commands/notify.js';
import { bugCommand } from './commands/bug.js';
import { paymentsCommand } from './commands/payments.js';
import { githubCommand } from './commands/github.js';
import { jobCommand } from './commands/job.js';
import { rbacCommand } from './commands/rbac.js';
import { auditCommand } from './commands/audit.js';
import { emailCommand } from './commands/email.js';
import { generateCommand } from './commands/generate.js';
import { askCommand } from './commands/ask.js';
import { skillCommand } from './commands/skill.js';
import { domainCommand } from './commands/domain.js';
import { realtimeCommand } from './commands/realtime.js';
import { testCommand } from './commands/test.js';
import { locationCommand } from './commands/location.js';
import { doctorCommand } from './commands/doctor.js';
import { updateCommand } from './commands/update.js';
import { relayCommand } from './commands/relay.js';
import { connectCommand } from './commands/setup.js';
import { uninstallCommand } from './commands/uninstall.js';
import { approvalCommand } from './commands/approval.js';
import { gmailCommand } from './commands/gmail.js';
import { textCommand } from './commands/text.js';
import { changelogCommand } from './commands/changelog.js';
import { maybePrintUpdateNotice } from './changelog.js';
import { HELP_SKILL_MAP, fetchAndPrintSkill } from './help-skills.js';
import { bold, dim, brand, muted, success } from './colors.js';
import { normalizeAliases, resolveTarget } from './flag-aliases.js';
import { installOutputTrace } from './trace.js';

// With GIPITY_TRACE_OUTPUT=1, tee all stdout/stderr to ~/.gipity/trace/
// (silent-success diagnosis, cli#125/#126/#108). No-op when the shim already
// installed the tee in this process - this covers gipcc/gipccd/direct runs.
installOutputTrace('index');

const __dirname = dirname(fileURLToPath(import.meta.url));
// Before any request: honor HTTP(S)_PROXY and give network failures a host + cause.
installNetworking();

const pkg = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf-8'));

// Local builds stamp dist/build-info.json (git SHA + dirty flag) via the npm
// `postbuild` hook, so `-v` can show whether the linked binary is your latest
// code. It is intentionally absent from published installs: the npm `files`
// allowlist ships only dist/**/*.js, so a released CLI prints a clean
// `v1.0.398` with no dev marker. package.json `version` stays the source of
// truth for the published release; this marker never touches it.
function versionLabel(): string {
  const base = `v${pkg.version}`;
  try {
    const info = JSON.parse(readFileSync(resolve(__dirname, 'build-info.json'), 'utf-8'));
    if (info?.sha) return `${base} (dev ${info.sha}${info.dirty ? ', modified' : ''})`;
  } catch {
    // No build-info.json (published install or pre-build) → clean version.
  }
  return base;
}

// Custom -v/--version output: include auth status so agents know whether
// the next CLI call will succeed. Intercepted before Commander parses,
// because Commander's built-in `.version()` only prints a string and exits.
{
  const args = process.argv.slice(2);
  if (args.length === 1 && (args[0] === '-v' || args[0] === '--version')) {
    // Three states, not two: a stale auth.json reads as "have an account"
    // but its session may be dead. "Expired" here means the refresh token
    // is gone (sessionExpired) - access-token expiry self-heals on the next
    // API call, so showing it would be a false alarm.
    const auth = getAuth();
    let authLine: string;
    if (!auth) {
      authLine = `${muted('Not logged in.')} Run: ${brand('gipity login')}`;
    } else if (sessionExpired()) {
      authLine = `${muted('Session expired for')} ${auth.email}${muted('. Run:')} ${brand('gipity login')}`;
    } else {
      authLine = `${success('Logged in')} as ${auth.email}`;
    }
    console.log('');
    console.log(`${brand(bold('Gipity'))} ${muted(versionLabel())}`);
    console.log(authLine);
    console.log('');
    process.exit(0);
  }
}

// ── Custom help formatting (subcommand pages keep default look) ─────────
function configureHelp(cmd: Command): void {
  cmd.configureHelp({
    formatHelp(cmd, helper) {
      const defaultHelp = Help.prototype.formatHelp.call(this, cmd, helper);
      return '\n' + defaultHelp + '\n';
    },
  });
}

const program = new Command();

// Global value-options (`--api-base <url>`) are only meaningful before the
// subcommand. Without this, commander interleaves program + subcommand option
// parsing and mis-reads a subcommand's `.requiredOption()` as missing when a
// global value-option precedes it (e.g. `gipity --api-base X workflow create
// --from Y`). enablePositionalOptions draws the boundary at the first command.
program.enablePositionalOptions();

// ── Command groups (lifecycle order; logical ordering within each) ─────
// Section names deliberately match the vocabulary of the generated CLAUDE.md
// primer and the skill docs ("build loop: add → edit → deploy → page
// inspect"), so an agent's first `--help` reads in the same terms as the rest
// of its context. Humans get the same win: sections follow the order you
// actually use them - orient, build, wire the backend, then everything else.
const startGroup     = [statusCommand, initCommand, skillCommand, changelogCommand, projectCommand];
const buildGroup     = [addCommand, removeCommand, brandCommand, saveCommand, loadCommand, deployCommand, envCommand, pageCommand, testCommand];
const backendGroup   = [dbCommand, fnCommand, secretsCommand, keyCommand, mcpCommand, logsCommand, jobCommand, workflowCommand, approvalCommand, memoryCommand];
const servicesGroup  = [serviceCommand, generateCommand, askCommand, notifyCommand, paymentsCommand, realtimeCommand, recordsCommand, rbacCommand, auditCommand, domainCommand, tokenCommand];
const filesGroup     = [syncCommand, fileCommand, pushCommand, uploadCommand, storageCommand];
const utilitiesGroup = [sandboxCommand, emailCommand, gmailCommand, locationCommand, textCommand, bugCommand];
const connectGroup   = [loginCommand, logoutCommand, buildCommand, githubCommand, creditsCommand, accountCommand, doctorCommand, updateCommand, uninstallCommand];

const HELP_SECTIONS: Array<{ title: string; cmds: Command[] }> = [
  { title: 'Start here',        cmds: startGroup },
  { title: 'App build & ship',  cmds: buildGroup },
  { title: 'App backend',       cmds: backendGroup },
  { title: 'App services',      cmds: servicesGroup },
  { title: 'Files',             cmds: filesGroup },
  { title: 'Utilities',         cmds: utilitiesGroup },
  { title: 'Connect & setup',   cmds: connectGroup },
];

// Per-command deep-docs cross-links, rendered as a "Docs:" epilog on each
// command's --help AND carried in the `help --json` manifest. This is the
// bridge agents actually need - from "found the command" to "know the API
// pattern" - without duplicating skill content in help text (skills stay the
// single source of truth; this maps names only). Keys must be real skill
// names (`gipity skill list`).
const SKILL_DOCS: Record<string, string> = {
  brand: 'web-app-basics',
  save: 'app-import',
  load: 'app-import',
  github: 'app-import',
  deploy: 'deploy',
  page: 'app-debugging',
  test: 'app-testing',
  db: 'app-database',
  fn: 'app-development',
  notify: 'app-notify',
  payments: 'app-payments',
  account: 'plans',
  records: 'app-records',
  key: 'app-auth',
  secrets: 'app-function-services',
  realtime: 'app-realtime',
  job: 'jobs',
  workflow: 'workflow',
  memory: 'workflow',
  upload: 'jobs',
  sandbox: 'sandbox-tools',
  gmail: 'email',
  email: 'email',
  location: 'app-location',
};

program
  .name('gipity')
  .description(`${brand(bold('Gipity CLI'))} ${dim('-')} ${GIPITY_TAGLINE.replace(/\.$/, '')}\n\n  ${dim('Hosting, databases, deploys, workflows, code execution, and monitoring - one place, agent-tuned. Pair with Claude Code or use standalone.')}`)
  .version(pkg.version, '-v, --version')
  .addOption(new Option('--api-base <url>', 'API base URL').hideHelp())
  .option('-y, --yes', 'Skip confirmation prompts')
  .option('--env <name>', 'Act on an app environment (dev, staging, ...) instead of prod');

// Commands that read --env themselves instead of having the config re-pointed:
// deploy creates the env on first use, and `env ...` always acts on the app.
const SELF_ENV_COMMANDS = new Set(['deploy', 'env']);

// Commands where an environment has no meaning, with why. Refused with that
// reason rather than re-pointed: re-pointing `gipity test` at an env's project
// found none of the app's tests there and looked like an empty suite.
const NO_ENV_COMMANDS: Record<string, string> = {
  test:
    'gipity test does not take --env. Tests never run against an environment: every run uses your ' +
    'working-tree source (functions, migrations, tests) in the app\'s own isolated test environment, ' +
    'with a throwaway database built from your migrations and seed files, so no environment\'s data ' +
    'or deployed code is involved and the result is the same for every env. Run `gipity test` without --env. ' +
    'To check a deployed environment, use `gipity fn call <name> --env <name>` or `gipity page inspect` on its URL.',
};

program.hook('preAction', async (_thisCommand, actionCommand) => {
  const globalOpts = program.opts();
  if (globalOpts.apiBase) setApiBaseOverride(globalOpts.apiBase);
  // `--env <name>` before or after the subcommand (registered on every leaf
  // below, like -y): point this invocation's project at that environment.
  // A group with its own action (`test`) also takes --env, so commander may
  // park it on the group for `gipity test history --env dev`: read the nearest.
  let envName: string | undefined;
  for (let c: Command | null = actionCommand; c && envName === undefined; c = c.parent) envName = c.opts().env;
  envName ??= globalOpts.env;
  setEnvOption(envName);
  let top: Command = actionCommand;
  while (top.parent && top.parent !== program) top = top.parent;
  if (envName && NO_ENV_COMMANDS[top.name()]) {
    console.error(NO_ENV_COMMANDS[top.name()]);
    process.exit(1);
  }
  if (envName && !SELF_ENV_COMMANDS.has(top.name())) await resolveEnvOverride(envName);
  refreshPrimersQuietly();
  // Honor `-y`/`--yes` whether it came before the subcommand (the global flag)
  // or after it (the per-command flag registered by enableYesEverywhere below),
  // so both `gipity -y memory delete ...` and `gipity memory delete ... --yes`
  // skip confirmation identically.
  if (globalOpts.yes || actionCommand.opts().yes) setAutoConfirm(true);
  rejectBlankIdArgs(actionCommand);
});

/** Keep this project's CLAUDE.md / AGENTS.md Gipity block current with this
 *  CLI. A failure (read-only file, odd permissions) never blocks the command
 *  the user ran: it's reported on stderr and the command goes ahead.
 *
 *  GIPITY_NO_PRIMER_REFRESH=1 skips it: for scripted runs (a deploy recipe,
 *  CI) in a git checkout that must stay exactly as committed. The block is
 *  then refreshed by the next command run without it. */
function refreshPrimersQuietly(): void {
  if (process.env.GIPITY_NO_PRIMER_REFRESH === '1') return;
  const root = getProjectRoot();
  if (!root) return;
  try {
    refreshExistingPrimers(root);
  } catch (err) {
    console.error(`Could not refresh this project's Gipity docs block: ${(err as Error).message}`);
  }
}

/** Re-point the linked project's config at env `name` for this invocation. */
async function resolveEnvOverride(name: string): Promise<void> {
  const config = getConfig();
  if (!config) {
    console.error('--env needs a Gipity project directory (run it where .gipity.json is).');
    process.exit(1);
  }
  const { get } = await import('./api.js');
  try {
    const res = await get<{ data: { name: string; guid: string; slug: string } }>(
      `/projects/${config.projectGuid}/envs/${encodeURIComponent(name)}`,
    );
    applyEnvOverride({ name, projectGuid: res.data.guid, projectSlug: res.data.slug });
  } catch (err) {
    console.error((err as Error).message);
    process.exit(1);
  }
}

// An identifier positional (<guid>, <runGuid>, <short_guid>, <id>, ...) passed
// as "" or whitespace - usually an unset shell variable - would otherwise go
// out as an empty path segment and come back as a confusing server error (or
// hit a different route entirely). Treat it like a missing argument, locally.
const ID_ARG = /(guid|id)$/i;
function rejectBlankIdArgs(cmd: Command): void {
  cmd.registeredArguments.forEach((arg, i) => {
    if (!arg.required || arg.variadic || !ID_ARG.test(arg.name())) return;
    const value = cmd.args[i];
    if (typeof value === 'string' && value.trim() === '') {
      cmd.error(`error: argument '${arg.name()}' must not be empty`, { code: 'commander.missingArgument' });
    }
  });
}

// Bracket non-JSON command output with leading/trailing blank lines centrally,
// so commands never hand-roll their own boundary spacing.
installOutputFrame(program);

// After an auto-update, the first interactive command says (once) how many
// changelog entries the user hasn't seen. Runs after the frame's leading blank
// line; never off a TTY or with --json, so agent and piped output stay clean.
program.hook('preAction', async (_thisCommand, actionCommand) => {
  let top: Command = actionCommand;
  while (top.parent && top.parent !== program) top = top.parent;
  if (top.name() === 'changelog') return;
  const opts = actionCommand.optsWithGlobals ? actionCommand.optsWithGlobals() : actionCommand.opts();
  await maybePrintUpdateNotice(pkg.version, {
    interactive: Boolean(process.stdout.isTTY) && !opts.json,
    print: (line) => console.log(line + '\n'),
  });
});

// ── Custom top-level help: version banner + grouped commands ────────────
program.configureHelp({
  formatHelp(cmd, helper) {
    const cmdColWidth = Math.max(
      ...HELP_SECTIONS.flatMap(s => s.cmds.map(c => c.name().length)),
    );
    const padCmd = (s: string) => s.padEnd(cmdColWidth);
    const opts = helper.visibleOptions(cmd);
    const optColWidth = opts.length ? Math.max(...opts.map(o => helper.optionTerm(o).length)) : 0;
    const padOpt = (s: string) => s.padEnd(optColWidth);
    const lines: string[] = [];

    lines.push('');
    lines.push(`${brand(bold('Gipity CLI'))} ${muted(versionLabel())}`);
    lines.push(dim(GIPITY_TAGLINE));
    lines.push(dim('Hosting, databases, deploys, workflows - one place. Pair with Claude Code or use standalone.'));
    lines.push(dim('Works with Claude Code, Codex, Aider, or any AI coding tool - no MCP server needed.'));
    lines.push('');

    lines.push(bold('Quick start:'));
    lines.push(`  ${brand('gipity login')}    ${dim('- authenticate first if you haven\'t already')}`);
    lines.push(`  ${brand('gipity init')}     ${dim('- link this dir + wire up every coding agent on this machine')}`);
    lines.push(`  ${brand('gipity build')}    ${dim('- or start from anywhere: pick a project, pick your agent, go')}`);
    lines.push('');

    lines.push(bold('Usage:'));
    lines.push(`  ${cmd.name()} [options] [command]`);
    lines.push('');

    if (opts.length) {
      lines.push(bold('Options:'));
      for (const o of opts) {
        lines.push(`  ${padOpt(helper.optionTerm(o))}  ${helper.optionDescription(o)}`);
      }
      lines.push('');
    }

    for (const section of HELP_SECTIONS) {
      lines.push(bold(`${section.title}:`));
      for (const c of section.cmds) {
        const term = c.name();
        const desc = c.description();
        lines.push(`  ${padCmd(term)}  ${desc}`);
      }
      lines.push('');
    }

    lines.push(dim(`Run "${cmd.name()} <command> --help" for details on a specific command.`));
    lines.push(dim(`Deep docs: "${cmd.name()} skill list". Machine-readable manifest: "${cmd.name()} help --json".`));
    lines.push('');
    return lines.join('\n');
  },
});

for (const cmd of HELP_SECTIONS.flatMap(s => s.cmds)) {
  configureHelp(cmd);
  // "Docs:" epilog bridging this command's --help to its skill doc.
  const skill = SKILL_DOCS[cmd.name()];
  if (skill) cmd.addHelpText('after', `Docs: gipity skill read ${skill}\n`);
  program.addCommand(cmd);
}

// Hidden legacy launcher: `gipity claude` predates `gipity build` and stays
// working forever (deployed relay daemons and the GUI installer invoke it)
// but is no longer advertised - not in help, not in the manifest, not in docs.
configureHelp(claudeCommand);
program.addCommand(claudeCommand, { hidden: true });

// Relay (driving this machine from the web, cloud devboxes) is parked: the
// commands still work where the server has the `relay` feature on, but they
// aren't advertised.
for (const cmd of [connectCommand, relayCommand]) {
  configureHelp(cmd);
  program.addCommand(cmd, { hidden: true });
}

// ── `gipity help [command]` + `help --json` machine-readable manifest ───
// The JSON manifest is generated from the SAME commander registry that
// renders human help, so it cannot drift: name, args, options, subcommands,
// group, and the skill cross-link per command. Meant for agents and tooling
// that want the full surface in one parseable shot instead of N --help calls.
program.helpCommand(false); // replace the builtin so we can add --json
interface ManifestOption { flags: string; description: string }
interface ManifestCommand {
  name: string;
  aliases: string[];
  description: string;
  usage: string;
  args: Array<{ name: string; required: boolean; description: string }>;
  options: ManifestOption[];
  subcommands: ManifestCommand[];
  skill: string | null;
}
function manifestCommand(c: Command): ManifestCommand {
  return {
    name: c.name(),
    aliases: c.aliases().slice(),
    description: c.description(),
    usage: `gipity ${fullCommandPath(c)} ${c.usage()}`.trim(),
    args: c.registeredArguments.map(a => ({
      name: a.name(),
      required: a.required,
      description: a.description || '',
    })),
    options: c.options.filter(o => !o.hidden).map(o => ({ flags: o.flags, description: o.description })),
    subcommands: c.commands.filter(sc => !(sc as Command & { _hidden?: boolean })._hidden).map(manifestCommand),
    skill: SKILL_DOCS[c.name()] ?? null,
  };
}
function fullCommandPath(c: Command): string {
  const parts: string[] = [];
  for (let cur: Command | null = c; cur && cur.parent; cur = cur.parent) parts.unshift(cur.name());
  return parts.join(' ');
}
program.addCommand(
  new Command('help')
    .description('Show help; --json emits the full command manifest for agents/tools')
    .argument('[command]', 'Show help for this command')
    .option('--json', 'Output every command (args, options, subcommands, docs links) as JSON')
    .action((name: string | undefined, opts: { json?: boolean }) => {
      if (opts.json) {
        const manifest = {
          name: 'gipity',
          version: pkg.version,
          docs: 'Run `gipity skill list` for deep task docs; each command may carry a `skill` cross-link.',
          sections: HELP_SECTIONS.map(s => ({
            title: s.title,
            commands: s.cmds.map(manifestCommand),
          })),
        };
        console.log(JSON.stringify(manifest, null, 2));
        return;
      }
      if (name) {
        const target = program.commands.find(c => c.name() === name || c.aliases().includes(name));
        if (target) target.help();
      }
      program.help();
    }),
);

// ── Malformed invocation → print the command's help inline, error FIRST and LAST ──
// When an agent guesses the wrong shape (excess args, unknown command/option,
// missing arg), don't make it run `--help` as a second trip: render that exact
// command's help inline. The one-line error is printed TWICE, bracketing the
// help. Agents bound context by piping CLI output through `| tail` OR `| head`,
// and either one alone silently eats a single copy of the error: a `head -20`
// over the 90-odd lines of root help shows the banner and nothing else, reading
// as success-with-no-result. Bracketing means whichever end survives truncation
// still carries the failure, while the help in between keeps doing its job (a
// guessed `gipity browser` still surfaces the real `page` from the catalog).
// addCommand doesn't inherit this, so apply recursively. (We render help
// ourselves rather than via showHelpAfterError so we control where the error
// lands.)
function fullCommandName(cmd: Command): string {
  const parts: string[] = [];
  for (let c: Command | null = cmd; c; c = c.parent) parts.unshift(c.name());
  return parts.join(' ');
}
// ── Excess positional -> name it ──
// Commander's stock excess-arguments error is just a count ("Expected 1 argument
// but got 2"), which leaves an agent to guess WHICH token was wrong. Override
// the message once (the method lives on the shared prototype, so this covers
// every command) to name the offending token(s). A `key=value` positional whose
// key IS a value option of the command never gets here: normalizeAliases reads
// it as `--key=value`. One that still arrives names no option, so say so and
// let the help below list the real ones. Bracketing/help still work: this only
// changes the string handed to outputError below.
(Command.prototype as unknown as { _excessArguments(a: string[]): void })._excessArguments =
  function (this: Command, receivedArgs: string[]): void {
    if ((this as unknown as { _allowExcessArguments: boolean })._allowExcessArguments) return;
    const expected = (this as unknown as { registeredArguments: unknown[] }).registeredArguments.length;
    const excess = receivedArgs.slice(expected);
    const forSubcommand = this.parent ? ` for '${this.name()}'` : '';
    const list = excess.map(a => `'${a}'`).join(', ');
    let message = `error: unexpected extra argument${excess.length === 1 ? '' : 's'} ${list}${forSubcommand}.`;
    const kv = excess.map(a => /^([A-Za-z][\w-]*)=/.exec(a)).find(Boolean);
    if (kv) {
      message += ` '${this.name()}' has no \`--${kv[1]}\` option; options are passed as \`--name <value>\`.`;
    }
    (this as unknown as { error(m: string, o: { code: string }): void })
      .error(message, { code: 'commander.excessArguments' });
  };

function enableHelpAfterError(cmd: Command): void {
  cmd.configureOutput({
    // Render the offending command's full help (via outputHelp, so addHelpText
    // blocks are included) FIRST, then the one-line error LAST. Both go to the
    // same writeErr stream synchronously, so the order holds. We do NOT call
    // showHelpAfterError - that would render help a second time, before the error.
    //
    // We must resolve the target command from argv rather than capturing `cmd`
    // here: commander shares ONE _outputConfiguration object across a command
    // and all its subcommands (copyInheritedSettings copies it by reference, and
    // configureOutput mutates it in place). So every subcommand's closure would
    // clobber its siblings', leaving only the last-registered subcommand's — and
    // an unknown option on `fn call` would print `fn delete`'s help. Installing
    // one identical, self-resolving handler everywhere sidesteps the clobber.
    outputError: (str, write) => {
      // Resolve the deepest (sub)command the user actually targeted.
      const target = resolveTarget(process.argv, program).leaf;
      const msg = str.replace(/\n+$/, '');
      write(`${msg}\n\n`);
      write(`Showing \`${fullCommandName(target)} --help\`:\n\n`);
      target.outputHelp({ error: true });
      write(`\n${msg}\n`);
    },
  });
  for (const sub of cmd.commands) enableHelpAfterError(sub);
}
enableHelpAfterError(program);

// ── `-y`/`--yes` accepted AFTER any subcommand, not only before it ──────
// The global `-y` lives on `program`, so Commander parses it only when it
// precedes the subcommand (`gipity -y memory delete ...`). Agents and humans
// instinctively append it instead (`gipity memory delete ... --yes`), which
// Commander would reject as an unknown option and dump help for. Register the
// flag on every leaf command so both positions work identically; the preAction
// hook honors whichever one was set. Skip commands that already declare their
// own `--yes` (e.g. `fn delete`, `db drop`, `remove`) to avoid a duplicate.
function enableYesEverywhere(cmd: Command): void {
  if (cmd.commands.length > 0) {
    for (const sub of cmd.commands) enableYesEverywhere(sub);
    return;
  }
  const hasYes = cmd.options.some(o => o.long === '--yes' || o.short === '-y');
  if (!hasYes) cmd.addOption(new Option('-y, --yes', 'Skip confirmation prompts').hideHelp());
}
enableYesEverywhere(program);

// Same for `--env <name>`: accepted after any leaf command too, and after a
// group that runs an action of its own (`gipity test [path]`), which otherwise
// rejected `gipity test --env dev` as an unknown option.
function enableEnvEverywhere(cmd: Command): void {
  if (cmd.commands.length > 0) {
    for (const sub of cmd.commands) enableEnvEverywhere(sub);
    if (!(cmd as unknown as { _actionHandler?: unknown })._actionHandler || cmd === program) return;
  }
  if (!cmd.options.some(o => o.long === '--env')) {
    cmd.addOption(new Option('--env <name>', 'Act on an app environment (dev, staging, ...) instead of prod').hideHelp());
  }
}
enableEnvEverywhere(program);

// ── `--help` on a guessed command -> unknown-command error, not the parent's help ──
// Commander handles `--help` before it resolves operands, so `gipity api-key
// --help` (no such command) printed the ROOT help and exited 0: a catalog dump
// that reads as success and never says the command doesn't exist. When the
// help target is a command group and the token after it names none of its
// subcommands, report the unknown command (with that group's help, bracketed
// like every other usage error) instead.
{
  const target = resolveTarget(process.argv, program);
  const helpAsked = process.argv.slice(2).some(a => a === '--help' || a === '-h');
  if (helpAsked && target.operand !== undefined && target.leaf.commands.length > 0
      && target.leaf.registeredArguments.length === 0) {
    target.leaf.error(`error: unknown command '${target.operand}'`, { code: 'commander.unknownCommand' });
  }
}

// Auto-fetch related skill docs when --help is run on a doc-bearing TOP-LEVEL
// command (e.g. `gipity fn --help`, `gipity db --help`). It must NOT fire for a
// subcommand's help: `gipity db query --help` should render commander's own
// usage for `db query`, not the parent's help plus a skill doc. So only trigger
// when the first token is a mapped command and nothing after it is a subcommand
// (every remaining token is a flag).
const argv = process.argv.slice(2);
const hasHelp = argv.includes('--help') || argv.includes('-h');
const topCmd = argv[0];
const targetsTopCmdOnly = argv.slice(1).every(a => a.startsWith('-'));
const mappedCmd =
  hasHelp && targetsTopCmdOnly && topCmd in HELP_SKILL_MAP ? topCmd : undefined;

if (mappedCmd) {
  const cmdObj = program.commands.find(c => c.name() === mappedCmd);
  if (cmdObj) {
    cmdObj.outputHelp();
    await fetchAndPrintSkill(HELP_SKILL_MAP[mappedCmd]);
    process.exit(0);
  }
}

// parseAsync (not parse) so commander awaits each command's returned promise
// before its postAction hook - that ordering is what keeps the output frame's
// trailing blank line after the command's async output instead of before it.
await program.parseAsync(normalizeAliases(process.argv, program));
