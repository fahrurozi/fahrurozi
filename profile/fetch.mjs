// Public GitHub data -> profile/data/github.json
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const at = (f) => new URL(f, import.meta.url);
const { username, excludeRepos } = JSON.parse(readFileSync(at('config.json')));
const token = process.env.GITHUB_TOKEN;
if (!token) {
  console.log('GITHUB_TOKEN is not set: skipping fetch, cards will use sample data.');
  process.exit(0);
}

const query = `query($login: String!, $after: String) {
  user(login: $login) {
    followers { totalCount }
    contributionsCollection {
      totalCommitContributions totalPullRequestContributions totalIssueContributions
      contributionCalendar { totalContributions weeks { contributionDays { date contributionCount contributionLevel weekday } } }
    }
    repositories(first: 100, after: $after, ownerAffiliations: OWNER, isFork: false, privacy: PUBLIC) {
      totalCount pageInfo { hasNextPage endCursor }
      nodes { name stargazerCount languages(first: 20) { edges { size node { name } } } }
    }
  }
}`;

const repos = [];
let user, after = null;
do {
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'user-agent': 'profile-cards' },
    body: JSON.stringify({ query, variables: { login: username, after } }),
  });
  const body = await res.json();
  if (!res.ok || body.errors || !body.data?.user) throw new Error(`GitHub API ${res.status}: ${JSON.stringify(body.errors ?? body)}`);
  user = body.data.user;
  repos.push(...user.repositories.nodes);
  after = user.repositories.pageInfo.hasNextPage ? user.repositories.pageInfo.endCursor : null;
} while (after);

const languages = {};
for (const r of repos) {
  if (excludeRepos.includes(r.name)) continue;
  for (const { size, node } of r.languages.edges) languages[node.name] = (languages[node.name] ?? 0) + size;
}

const c = user.contributionsCollection;
const LEVEL = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
mkdirSync(at('data/'), { recursive: true });
writeFileSync(at('data/github.json'), JSON.stringify({
  commits: c.totalCommitContributions,
  prs: c.totalPullRequestContributions,
  issues: c.totalIssueContributions,
  stars: repos.reduce((n, r) => n + r.stargazerCount, 0),
  repos: user.repositories.totalCount,
  followers: user.followers.totalCount,
  contributions: c.contributionCalendar.totalContributions,
  days: c.contributionCalendar.weeks.flatMap((w) => w.contributionDays)
    .map((d) => ({ date: d.date, count: d.contributionCount, level: LEVEL[d.contributionLevel], weekday: d.weekday })),
  languages,
}, null, 1));
console.log(`Fetched ${repos.length} repos for ${username}.`);
