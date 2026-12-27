// Writes README.md and maps/*.md from the public lineup data of zum.gg. Node 20+, no dependencies.
// A file is written only when its text changed, so a run without news leaves nothing to commit.
import { mkdir, readFile, writeFile } from 'node:fs/promises'

const SITE = 'https://zum.gg'
const API = `${SITE}/api/public/cs2/lineups/maps`
const ROOT = new URL('../', import.meta.url)

const GRENADES = { smoke: 'Smoke', flash: 'Flash', molotov: 'Molotov', he: 'HE' }
const PLURALS = { smoke: 'Smokes', flash: 'Flashes', molotov: 'Molotovs', he: 'HE' }
const SIDES = { t: 'T', ct: 'CT', any: 'Any' }
const BUTTONS = { left: 'left click', right: 'right click', left_right: 'left + right click' }

const read = async (url) => {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'cs2-lineups-export' },
    signal: AbortSignal.timeout(20_000),
  })
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return response.json()
}

const cell = (text) => String(text).replaceAll('|', '\\|').replaceAll(/\s+/g, ' ').trim()
const nameOf = (names, fallback) => names?.en ?? fallback
const page = (map, slug) => `${SITE}/en/cs2/lineups/${map}${slug ? `/${slug}` : ''}`
const table = (head, rows) =>
  [head, head.map(() => '---'), ...rows].map((row) => `| ${row.join(' | ')} |`).join('\n')

const throwOf = ({ stance, jump, movement, buttons }) =>
  [
    stance === 'crouching' ? 'crouching' : null,
    movement === 'none' ? null : { walk: 'walking', run: 'running' }[movement],
    jump === 'jumpthrow' ? 'jump throw' : null,
    BUTTONS[buttons],
  ]
    .filter(Boolean)
    .join(', ')

const mapFile = (map) => {
  const name = nameOf(map.name, map.slug)
  const spots = new Map(map.spots.map((spot) => [spot.slug, nameOf(spot.name, spot.slug)]))
  const spot = (slug) => spots.get(slug) ?? slug
  const lineups = map.lineups
    .filter(({ locales }) => locales.includes('en'))
    .map((lineup) => ({ ...lineup, to: spot(lineup.to_spot), from: spot(lineup.from_spot) }))
    .sort(
      (a, b) =>
        a.grenade.localeCompare(b.grenade) ||
        a.to.localeCompare(b.to) ||
        a.from.localeCompare(b.from) ||
        a.public_id.localeCompare(b.public_id),
    )
  const kinds = Object.keys(GRENADES).filter((kind) => lineups.some((l) => l.grenade === kind))
  const rows = (kind) =>
    lineups
      .filter((lineup) => lineup.grenade === kind)
      .map((lineup) => {
        const variant = lineup.variant_label?.en
        const title = `${lineup.to} ${GRENADES[kind].toLowerCase()} from ${lineup.from}${variant ? `, ${variant}` : ''}`
        return [
          `[${cell(title)}](${page(map.slug, lineup.canonical.slug)})`,
          SIDES[lineup.side] ?? lineup.side,
          cell(lineup.from),
          cell(lineup.to),
          throwOf(lineup.throw),
        ]
      })
  const sections = kinds.map(
    (kind) =>
      `## ${PLURALS[kind]}\n\n${table(['Lineup', 'Side', 'From', 'To', 'Throw'], rows(kind))}\n`,
  )
  const count = (kind) => lineups.filter(({ grenade }) => grenade === kind).length
  return {
    slug: map.slug,
    name,
    counts: Object.fromEntries(Object.keys(GRENADES).map((kind) => [kind, count(kind)])),
    text: `# ${name} lineups for CS2\n\n${lineups.length} grenade lineups for ${name}. Each link opens the throw on [zum.gg](${page(map.slug)}): where to stand, where to aim and where it lands.\n\n${sections.join('\n')}\n[All maps](../README.md)\n`,
  }
}

const readme = (maps) => {
  const kinds = Object.keys(GRENADES).filter((kind) => maps.some(({ counts }) => counts[kind] > 0))
  const total = maps.reduce((all, { counts }) => all + kinds.reduce((n, k) => n + counts[k], 0), 0)
  const rows = maps.map(({ slug, name, counts }) => [
    `[${name}](maps/${slug}.md)`,
    ...kinds.map((kind) => counts[kind]),
    `[zum.gg](${page(slug)})`,
  ])
  return `# CS2 grenade lineups

${total} Counter-Strike 2 grenade lineups on ${maps.length} maps, as plain Markdown tables: side, where to throw from, where it lands and how to throw. Every row links to its page on [zum.gg](${SITE}/en/cs2/lineups) with the position, the aim and the landing spot.

${table(['Map', ...kinds.map((kind) => PLURALS[kind]), 'With pictures'], rows)}

## Where the data comes from

The tables are built by [\`scripts/build.mjs\`](scripts/build.mjs) from the lineups published on zum.gg and refreshed once a week. Please do not edit them by hand: the next refresh would overwrite the change. Found a lineup that no longer works? Open an issue.

## License

[CC BY 4.0](LICENSE). You may reuse the tables, also commercially, as long as you credit the source with a link to ${SITE}.

Counter-Strike is a trademark of Valve Corporation. This project is not affiliated with Valve.
`
}

const save = async (path, text) => {
  const file = new URL(path, ROOT)
  const before = await readFile(file, 'utf8').catch(() => null)
  if (before === text) return
  await writeFile(file, text)
  console.log(`written ${path}`)
}

const { items } = await read(API)
if (!items?.length) throw new Error('No maps: nothing is written')
const maps = []
for (const { slug } of items) maps.push(mapFile(await read(`${API}/${slug}`)))
maps.sort((a, b) => a.name.localeCompare(b.name))
await mkdir(new URL('maps/', ROOT), { recursive: true })
for (const map of maps) await save(`maps/${map.slug}.md`, map.text)
await save('README.md', readme(maps))
