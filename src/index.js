const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { collectFiles, scanText, buildSarif, buildMarkdownReport } = require('./scanner');

const POLAR_ORG_ID = '851767e0-8e67-4d0e-aa95-508a41d0eb48';
const POLAR_VALIDATE_URL = 'https://api.polar.sh/v1/customer-portal/license-keys/validate';
const CHECKOUT_URL = 'https://buy.polar.sh/polar_cl_HbYqN5ioWnjlSCGHNtivFEDfvJyt1MuzUgdHS45oflQ';
const FREE_PRIVATE_FILE_LIMIT = 50;

function getInput(name, fallback = '') {
  const key = `INPUT_${name.replace(/ /g, '_').toUpperCase()}`;
  const val = process.env[key];
  return val !== undefined && val !== '' ? val.trim() : fallback;
}

function setOutput(name, value) {
  const outFile = process.env.GITHUB_OUTPUT;
  if (outFile) {
    fs.appendFileSync(outFile, `${name}=${value}\n`, 'utf8');
  }
}

async function validatePolarLicense(key) {
  if (!key || key.length < 8) return false;
  try {
    const res = await fetch(POLAR_VALIDATE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ key, organization_id: POLAR_ORG_ID, benefit_id: 'bc6bfc46-fede-4523-8278-8bf171a38e3a' })
    });
    if (!res.ok) return false;
    const data = await res.json();
    const st = String(data.status || '').toLowerCase();
    return st === 'granted';
  } catch (_) {
    return false;
  }
}

function detectRepoVisibility() {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (eventPath && fs.existsSync(eventPath)) {
    try {
      const ev = JSON.parse(fs.readFileSync(eventPath, 'utf8'));
      if (ev.repository && typeof ev.repository.private === 'boolean') {
        return { isPrivate: ev.repository.private, prNumber: ev.pull_request ? ev.pull_request.number : null };
      }
    } catch (_) {}
  }
  return { isPrivate: false, prNumber: null };
}

function getDiffFiles(rootDir) {
  try {
    const out = execSync('git diff --name-only HEAD~1 HEAD', { cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((rel) => ({ full: path.join(rootDir, rel), rel }))
      .filter((f) => fs.existsSync(f.full));
  } catch (_) {
    return null;
  }
}

async function upsertPrComment(token, repo, prNumber, markdown) {
  if (!token || !repo || !prNumber) return;
  const baseHeaders = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'User-Agent': 'EnvGuard-CI-Action/1.0'
  };
  try {
    const listRes = await fetch(`https://api.github.com/repos/${repo}/issues/${prNumber}/comments?per_page=50`, {
      headers: baseHeaders
    });
    let existingId = null;
    if (listRes.ok) {
      const comments = await listRes.json();
      const found = comments.find((c) => c.body && c.body.includes('<!-- envguard-ci-report -->'));
      if (found) existingId = found.id;
    }
    const url = existingId
      ? `https://api.github.com/repos/${repo}/issues/comments/${existingId}`
      : `https://api.github.com/repos/${repo}/issues/${prNumber}/comments`;
    await fetch(url, {
      method: existingId ? 'PATCH' : 'POST',
      headers: { ...baseHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: markdown })
    });
  } catch (err) {
    console.log(`::warning::EnvGuard CI could not post PR comment: ${err.message}`);
  }
}

async function run() {
  const workspace = process.env.GITHUB_WORKSPACE || process.cwd();
  const scanPath = path.resolve(workspace, getInput('path', '.'));
  const failOnLeak = getInput('fail_on_leak', 'true').toLowerCase() !== 'false';
  const scanDiffOnly = getInput('scan_diff_only', 'false').toLowerCase() === 'true';
  const githubToken = getInput('github_token', '');
  const licenseKey = getInput('license_key', '');
  const customPatternsRaw = getInput('custom_patterns', '');
  const sarifFile = getInput('sarif_file', '');
  const ignorePaths = getInput('ignore_paths', '').split(',').filter(Boolean);

  const { isPrivate, prNumber } = detectRepoVisibility();
  const isPro = licenseKey ? await validatePolarLicense(licenseKey) : false;

  if (licenseKey && !isPro) {
    console.log(`::warning::EnvGuard CI Pro license key could not be validated. Get an active key: ${CHECKOUT_URL}`);
  }

  let customRules = [];
  if (customPatternsRaw) {
    if (!isPro) {
      console.log(`::warning::custom_patterns requires EnvGuard CI Pro ($19/mo): ${CHECKOUT_URL}`);
    } else {
      customRules = customPatternsRaw
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean)
        .map((pat, idx) => ({
          id: `custom-rule-${idx + 1}`,
          name: `Custom Secret Rule #${idx + 1}`,
          severity: 'HIGH',
          regex: new RegExp(pat, 'g')
        }));
    }
  }

  let files = scanDiffOnly ? getDiffFiles(scanPath) : null;
  if (!files) {
    files = collectFiles(scanPath, ignorePaths, 5000);
  }

  let truncated = false;
  if (isPrivate && !isPro && files.length > FREE_PRIVATE_FILE_LIMIT) {
    files = files.slice(0, FREE_PRIVATE_FILE_LIMIT);
    truncated = true;
    console.log(`::notice::Private repository free tier scans up to ${FREE_PRIVATE_FILE_LIMIT} files. Upgrade to EnvGuard CI Pro ($19/mo) for unlimited private repo scanning: ${CHECKOUT_URL}`);
  }

  const allFindings = [];
  for (const f of files) {
    try {
      const stat = fs.statSync(f.full);
      if (stat.size > 512 * 1024) continue;
      const content = fs.readFileSync(f.full, 'utf8');
      allFindings.push(...scanText(content, f.rel, customRules));
    } catch (_) {}
  }

  for (const hit of allFindings) {
    const level = hit.severity === 'MEDIUM' ? 'warning' : 'error';
    console.log(`::${level} file=${hit.file},line=${hit.line},col=${hit.column}::[EnvGuard CI] ${hit.rule}: ${hit.masked}`);
  }

  const report = buildMarkdownReport(allFindings, files.length, { truncated, checkoutUrl: CHECKOUT_URL });
  const summaryFile = process.env.GITHUB_STEP_SUMMARY;
  if (summaryFile) {
    fs.appendFileSync(summaryFile, report, 'utf8');
  }

  if (sarifFile) {
    if (!isPro) {
      console.log(`::warning::sarif_file export requires EnvGuard CI Pro ($19/mo): ${CHECKOUT_URL}`);
    } else {
      fs.writeFileSync(path.resolve(workspace, sarifFile), JSON.stringify(buildSarif(allFindings), null, 2), 'utf8');
    }
  }

  if (githubToken && prNumber && process.env.GITHUB_REPOSITORY) {
    await upsertPrComment(githubToken, process.env.GITHUB_REPOSITORY, prNumber, report);
  }

  const status = allFindings.length > 0 && failOnLeak ? 'fail' : 'pass';
  setOutput('findings_count', String(allFindings.length));
  setOutput('files_scanned', String(files.length));
  setOutput('status', status);

  console.log(`EnvGuard CI scanned ${files.length} file(s): ${allFindings.length} finding(s) (${status.toUpperCase()}).`);
  if (status === 'fail') {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error(`::error::EnvGuard CI unexpected error: ${err.message}`);
  process.exit(1);
});
