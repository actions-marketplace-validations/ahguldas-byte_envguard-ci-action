const fs = require('fs');
const path = require('path');

const DEFAULT_IGNORE_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.venv',
  'venv',
  '__pycache__',
  'vendor',
  'target',
  '.idea',
  '.vscode',
  'coverage'
]);

const DEFAULT_IGNORE_FILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'Cargo.lock',
  'poetry.lock',
  'composer.lock'
]);

const TEXT_EXTENSIONS = new Set([
  '.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs',
  '.py', '.rb', '.go', '.rs', '.java', '.kt', '.cs', '.php', '.swift',
  '.json', '.yml', '.yaml', '.toml', '.ini', '.cfg', '.conf', '.xml', '.properties',
  '.sh', '.bash', '.zsh', '.ps1', '.bat', '.cmd',
  '.env', '.tfvars', '.tf', '.sql', '.md', '.txt', '.html', '.dockerfile'
]);

const BUILTIN_RULES = [
  { id: 'aws-access-key', name: 'AWS Access Key ID', severity: 'HIGH', regex: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { id: 'stripe-live-secret', name: 'Stripe Live Secret Key', severity: 'CRITICAL', regex: /\bsk_live_[0-9a-zA-Z]{20,}\b/g },
  { id: 'stripe-restricted', name: 'Stripe Live Restricted Key', severity: 'HIGH', regex: /\brk_live_[0-9a-zA-Z]{20,}\b/g },
  { id: 'openai-api-key', name: 'OpenAI API Key', severity: 'CRITICAL', regex: /\bsk-(?:proj-|svcacct-)?[0-9a-zA-Z_-]{32,}\b/g },
  { id: 'anthropic-api-key', name: 'Anthropic API Key', severity: 'CRITICAL', regex: /\bsk-ant-[0-9a-zA-Z_-]{24,}\b/g },
  { id: 'github-pat', name: 'GitHub Personal Access Token', severity: 'CRITICAL', regex: /\b(ghp|gho|ghu|ghs|ghr)_[0-9a-zA-Z]{30,}\b/g },
  { id: 'github-fine-pat', name: 'GitHub Fine-Grained Token', severity: 'CRITICAL', regex: /\bgithub_pat_[0-9a-zA-Z_]{40,}\b/g },
  { id: 'slack-token', name: 'Slack API Token', severity: 'HIGH', regex: /\bxox[baprs]-[0-9a-zA-Z-]{16,}\b/g },
  { id: 'google-api-key', name: 'Google Cloud / Gemini API Key', severity: 'HIGH', regex: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { id: 'shopify-admin-token', name: 'Shopify Admin Access Token', severity: 'CRITICAL', regex: /\bshpat_[0-9a-fA-F]{32,}\b/g },
  { id: 'shopify-shared-secret', name: 'Shopify App Secret', severity: 'HIGH', regex: /\bshpss_[0-9a-fA-F]{32,}\b/g },
  { id: 'polar-token', name: 'Polar.sh Access Token', severity: 'CRITICAL', regex: /\bpolar_oat_[0-9a-zA-Z_-]{20,}\b/g },
  { id: 'sendgrid-key', name: 'SendGrid API Key', severity: 'HIGH', regex: /\bSG\.[0-9A-Za-z_-]{20,}\.[0-9A-Za-z_-]{20,}\b/g },
  { id: 'twilio-key', name: 'Twilio API Key', severity: 'HIGH', regex: /\bSK[0-9a-fA-F]{32}\b/g },
  { id: 'private-key-block', name: 'Private Key Block', severity: 'CRITICAL', regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g },
  { id: 'db-url-creds', name: 'Database URL with Embedded Password', severity: 'HIGH', regex: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s'"`]+:[^@\s'"`]{4,}@[^\s'"`]+/gi },
  { id: 'hardcoded-secret', name: 'Hardcoded Secret Assignment', severity: 'MEDIUM', regex: /\b(?:api_key|api_secret|client_secret|access_token|private_key|webhook_secret)\s*[:=]\s*['"`][A-Za-z0-9_\-./+=]{20,}['"`]/gi }
];

const PLACEHOLDER_RE = /(example|sample|dummy|placeholder|your_|xxxx|000000|123456|changeme|replace_me|test_key|fake_key|redacted|masked)/i;

function maskSecret(str) {
  const s = String(str || '');
  if (s.length <= 6) return '••••••';
  return `${s.slice(0, 4)}${'•'.repeat(Math.min(12, s.length - 6))}${s.slice(-2)}`;
}

function isCommittedRealEnvFile(relPath) {
  const base = path.basename(relPath).toLowerCase();
  if (base === '.env') return true;
  if (base.startsWith('.env.') || base.endsWith('.env')) {
    if (base.includes('example') || base.includes('sample') || base.includes('template') || base.includes('dist')) {
      return false;
    }
    return true;
  }
  return false;
}

function isScannableFile(filePath) {
  const base = path.basename(filePath);
  const lower = base.toLowerCase();
  if (DEFAULT_IGNORE_FILES.has(lower)) return false;
  if (lower.startsWith('.env') || lower === 'dockerfile') return true;
  const ext = path.extname(lower);
  return TEXT_EXTENSIONS.has(ext);
}

function collectFiles(rootDir, extraIgnores = [], maxFiles = 5000) {
  const results = [];
  const ignoreSubs = extraIgnores.map((s) => s.trim().toLowerCase()).filter(Boolean);

  function walk(dir) {
    if (results.length >= maxFiles) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (_) {
      return;
    }
    for (const ent of entries) {
      if (results.length >= maxFiles) return;
      if (ent.isDirectory()) {
        if (DEFAULT_IGNORE_DIRS.has(ent.name)) continue;
        walk(path.join(dir, ent.name));
      } else if (ent.isFile()) {
        const full = path.join(dir, ent.name);
        const rel = path.relative(rootDir, full).replace(/\\/g, '/');
        if (ignoreSubs.some((sub) => rel.toLowerCase().includes(sub))) continue;
        if (!isScannableFile(full)) continue;
        results.push({ full, rel });
      }
    }
  }

  walk(rootDir);
  return results;
}

function scanText(text, relPath, customRules = []) {
  const findings = [];
  const rules = [...BUILTIN_RULES, ...customRules];
  const lines = String(text || '').split(/\r?\n/);

  if (isCommittedRealEnvFile(relPath)) {
    findings.push({
      ruleId: 'committed-env-file',
      rule: 'Real .env File Committed to Repository',
      severity: 'CRITICAL',
      file: relPath,
      line: 1,
      column: 1,
      masked: path.basename(relPath)
    });
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line || line.length > 4000) continue;
    if (line.includes('envguard-ignore')) continue;

    for (const rule of rules) {
      rule.regex.lastIndex = 0;
      let m;
      while ((m = rule.regex.exec(line)) !== null) {
        const hit = m[0];
        if (PLACEHOLDER_RE.test(hit)) continue;
        findings.push({
          ruleId: rule.id,
          rule: rule.name,
          severity: rule.severity,
          file: relPath,
          line: i + 1,
          column: m.index + 1,
          masked: maskSecret(hit)
        });
      }
    }
  }
  return findings;
}

function buildSarif(findings) {
  return {
    version: '2.1.0',
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    runs: [
      {
        tool: {
          driver: {
            name: 'EnvGuard CI',
            informationUri: 'https://github.com/ahguldas-byte/envguard-ci-action',
            version: '1.0.0'
          }
        },
        results: findings.map((f) => ({
          ruleId: f.ruleId,
          level: f.severity === 'MEDIUM' ? 'warning' : 'error',
          message: { text: `${f.rule} detected (${f.masked})` },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: f.file },
                region: { startLine: f.line, startColumn: f.column }
              }
            }
          ]
        }))
      }
    ]
  };
}

function buildMarkdownReport(findings, filesScanned, meta = {}) {
  const header = findings.length === 0
    ? `### ✅ EnvGuard CI — Zero Secret Leaks Detected`
    : `### 🛡️ EnvGuard CI — Blocked ${findings.length} Potential Secret Leak(s)`;

  const lines = [
    '<!-- envguard-ci-report -->',
    header,
    '',
    `Scanned **${filesScanned}** file(s)${meta.truncated ? ` _(Free private-repo cap: 50 files — [Upgrade to EnvGuard CI Pro ($19/mo)](${meta.checkoutUrl}) for unlimited private repo scanning, custom regex rules & SARIF)_` : ''}.`,
    ''
  ];

  if (findings.length > 0) {
    lines.push('| Severity | Rule | File | Line | Masked Match |');
    lines.push('|---|---|---|---:|---|');
    for (const f of findings.slice(0, 50)) {
      lines.push(`| **${f.severity}** | ${f.rule} | \`${f.file}\` | ${f.line} | \`${f.masked}\` |`);
    }
    if (findings.length > 50) {
      lines.push('', `_...and ${findings.length - 50} more findings._`);
    }
    lines.push('', '> Add `// envguard-ignore` on a line to suppress an intentional test fixture.');
  }

  return lines.join('\n') + '\n';
}

module.exports = {
  BUILTIN_RULES,
  maskSecret,
  isCommittedRealEnvFile,
  collectFiles,
  scanText,
  buildSarif,
  buildMarkdownReport
};
