// Invented texts for "paste from your own book", in several layouts, as a group might copy them
// from a PDF, an ebook or a scan. Every name, label, number and sentence here is made up for the
// tests ("Test Facility A"...): nothing comes from any book, and the layouts are invented too.

/** 1. "Label: value" lines, a blank line between facilities. Labels of an invented book. */
export const LABEL_VALUE = `Title: Test Facility A
Rank: 3
Kind: Plain
Footprint: Snug
Staff: 2
Duties: Tinker, Barter
Yield: Tinker: 1d4 gadgets in 7 days, costs 20 gp
Yield: Barter: earns 2d6 gp
Ref: p. 12

Title: Test Facility B
Rank: 5
Kind: Gated
Footprint: Garrison
Staff: 1
Duties: Tinker
Yield: Tinker: 2 lamps, costs 5 gp; check 1d20, DC 12
Ref: p. 13
`;

/** The same invented book, a second batch: same labels, other facilities. */
export const LABEL_VALUE_2 = `Title: Test Facility K
Rank: 2
Kind: Plain
Footprint: Snug
Staff: 3
Duties: Barter
Yield: Barter: earns 1d6 gp
Ref: p. 20

Title: Test Facility L
Rank: 7
Kind: Gated
Footprint: Garrison
Staff: 2
Duties: Tinker
Yield: Tinker: 1d4 gadgets in 7 days, costs 20 gp
Ref: p. 21
`;

/** 2. A heading in capitals, then bullets (with dashes and odd bullets), orders as a nested list. */
export const HEADING_BULLETS = `TEST FACILITY C
• Needs: level 4 and a lantern
• Room: Ample (9 squares)
• Workers: one
• Jobs:
   – Forage: 2 bundles of herbs (5 days)
   – Muster: 1d4 recruits, costs 10 gp
A quiet hall with a long table, invented for the tests.

TEST FACILITY D
• Needs: none
• Room: Snug (4 squares)
• Workers: 2
• Jobs:
   – Forage: 3 bundles of herbs
Smells of hay.
`;

/** 3. A PDF extract: two columns run together, a running header with page numbers, hyphenated breaks. */
export function pdfExtract() {
  // Each column is about 40 characters wide, justified as a PDF's are, the second starting at 44.
  const left = [
    'Test Facility E',
    'Grade: 2',
    'Footprint: Snug',
    'Staff: 1',
    'Duties: Tinker',
    'Yield: Tinker: 1d6 gadgets in 10 days,',
    'costs 15 gp',
    'A narrow workshop under the stairs, full',
    'of invented smells and old tools, where',
    'the staff mend what the keep has bro-',
    'ken and make the gadgets it sells.',
  ];
  const right = [
    'Test Facility F',
    'Grade: 6',
    'Footprint: Ample',
    'Staff: 3',
    'Duties: Barter',
    'Yield: Barter: earns 3d6 gp',
    'A counting-house where the clerks keep',
    'invented ledgers of every trade made in',
    'the keep, and argue about the prices of',
    'every gadget the workshop next door ma-',
    'kes.',
  ];
  const body = left.map((l, i) => `${l.padEnd(44)}${right[i] || ''}`);
  const page = (n, lines) => [`An Invented Handbook of Keeps ${n}`, '', ...lines, '', `${n}`, ''];
  const more = [
    'Test Facility G',
    'Grade: 1',
    'Footprint: Snug',
    'Staff: 1',
    'Duties: Tinker',
    'Yield: Tinker: 2 gadgets',
    'A tiny forge in a lean-',
    'to by the gate.',
  ];
  return [...page(41, body), ...page(42, more), ...page(43, ['Test Facility H', 'Grade: 2', 'Footprint: Snug', 'Staff: 1', 'Duties: Barter', 'Yield: Barter: earns 1d4 gp'])].join('\n');
}

/** 4. A scan's OCR: ligatures, smart quotes, soft hyphens, letters read in numbers and dice. */
export const OCR = `Test Facility I
Rank: l
Kind: Plain
Footprint: Snug (l6 squares)
Staff: 2
Duties: Tinker
Yield: Tinker: ld4 gadgets in 1O days, costs 5O gp
Ref: p. 3O
An oﬃce for “invented” ﬁles and work­
ers who ﬂee at dusk.

Test Facility J
Rank: 4
Kind: Plain
Footprint: Snug
Staff: O
Duties: Barter
Yield: Barter: earns 2d6 gp; check 1d2O, DC l2
`;

/** 5. Tables: an event table with tabs, with pipes, column-aligned with spaces, and run together. */
export const EVENTS_TABS = `Test happenings (d100)
01–40\tQuiet days
41–65\tFound coins: gain 2d6 gp
66–85\tA leaky roof. The stores lose 10 gp to the
\twater and the mould.
86–99\tAn invented raid
00\tA travelling tinker`;

export const EVENTS_PIPES = `| d6 | Happening | Details |
|----|-----------|---------|
| 1–2 | Quiet days | Nothing stirs. |
| 3–4 | Found coins | The staff find 2d6 gp. |
| 5 | Leaky roof | Pay 5 gp for repairs. |
| 6 | Invented raid | Raiders at the gate. |`;

export const EVENTS_SPACES = `Roll   Happening
1-3    Quiet days
4-5    Found coins: gain 1d6 gp
6+     An invented raid`;

export const EVENTS_RUNON = `Test troubles
01-40Nothing stirs
41-75Found coins: gain 2d6 gp
76-00An invented raid at the gate`;

export const LEVELS_PIPES = `| Rank | Gated |
| 1st | 0 |
| 4th | 1 |
| 8th | 2 |
| 12th | 3 |`;

export const LEVELS_SPACES = `Level   Gated   Lofty
1       —       0
4       1       0
8       2       1`;

export const SIZES_SPACES = `Size      Room          Cost       Time
Snug      4 squares     200 gp     10 days
Ample     9 squares     450 gp     20 days
Garrison  16 squares    900 gp     35 days`;

export const SIZES_TABS = `Snug\t4\t200 gp\t10 days
Ample\t9\t450 gp\t20 days`;

/** Sixty invented facilities in one paste, for speed (a whole chapter). */
export function batch(n = 60) {
  const out = [];
  for (let i = 1; i <= n; i++) {
    out.push(`Title: Test Facility ${i}
Rank: ${1 + (i % 9)}
Kind: ${i % 3 ? 'Plain' : 'Gated'}
Footprint: ${i % 2 ? 'Snug' : 'Garrison'}
Staff: ${i % 4}
Duties: ${i % 2 ? 'Tinker, Barter' : 'Tinker'}
Yield: Tinker: 1d${4 + (i % 3) * 2} gadgets in ${5 + (i % 5)} days, costs ${10 + i} gp
${i % 2 ? `Yield: Barter: earns ${1 + (i % 3)}d6 gp\n` : ''}Ref: p. ${100 + i}
An invented note about test facility ${i}, which wraps onto a
second line in the paste.
`);
  }
  return out.join('\n');
}

/** 6. Title-case headings, then "Label — value" lines with long dashes (the browser test's layout). */
export const DASHES = `Test Facility Alpha
Tier — 2
Group — Plain
Footprint — Snug (4 squares)
Crew — 2
Tasks — Tinker, Barter
Tinker — 1d4 gadgets in 7 days, costs 20 gp
Barter — earns 2d6 gp
Where — sheet 3

Test Facility Beta
Tier — 5
Group — Gated
Footprint — Garrison (16 squares)
Crew — 1
Tasks — Tinker
Tinker — 2 lamps; check 1d20, DC 12
Where — sheet 4
`;
