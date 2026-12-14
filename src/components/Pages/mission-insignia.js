// Decorative insignia only. Progress, availability and award status live outside the artwork.
const ink = '#060e1a';
const ivory = '#fff1cc';

function node(parent, tag, attrs) {
  const child = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attrs)) child.setAttribute(key, value);
  if (parent) parent.append(child);
  return child;
}

function path(parent, d, fill, stroke = 'none', width = 0, extra = {}) {
  node(parent, 'path', { d, fill, stroke, 'stroke-width': width, ...extra });
}

function star(parent, x, y, size, fill) {
  path(parent, 'M0 -10L2.6 -3.4L9.6 -3L4.1 1.5L5.9 8.4L0 4.5L-5.9 8.4L-4.1 1.5L-9.6 -3L-2.6 -3.4Z',
    fill, 'none', 0, { transform: 'translate(' + x + ' ' + y + ') scale(' + size / 10 + ')' });
}

// A dark rolled edge, short satin stitches and a raised inner cord.
function border(svg, outline, thread, edge) {
  path(svg, outline, '#0d1b2e', '#030811', 15);
  path(svg, outline, 'none', '#253042', 11);
  path(svg, outline, 'none', '#101927', 10, { 'stroke-dasharray': '1.6 2.3', 'stroke-linecap': 'butt' });
  path(svg, outline, 'none', ink, 5);
  path(svg, outline, 'none', edge, 3.6);
  path(svg, outline, 'none', thread, 1.6, { transform: 'translate(0 -0.7)' });
}

function standard(svg) {
  border(svg, 'M45 10H115L143 38V82Q143 119 80 150Q17 119 17 82V38Z', ivory, '#df9a2f');
  path(svg, 'M80 16H112L137 41V82Q137 115 80 143Z', '#1d2c40');
  path(svg, 'M44 109L80 124L116 109L109 118L80 134L51 118Z', '#be782a');
  path(svg, 'M44 109L80 124L116 109L110 116L80 129L50 116Z', '#ffcc54');
  path(svg, 'M51 39L64 107', 'none', ink, 13);
  path(svg, 'M51 39L64 107', 'none', '#be8b49', 7);
  path(svg, 'M50 39L63 107', 'none', ivory, 4);
  node(svg, 'circle', { cx: 50, cy: 35, r: 6, fill: ivory, stroke: ink, 'stroke-width': 2 });
  const fabric = 'M56 41Q74 25 98 37Q114 46 126 37L123 85Q111 95 92 87Q76 81 64 91Z';
  path(svg, fabric, '#e78a19', ink, 5);
  path(svg, 'M56 41Q74 25 98 37Q114 46 126 37L124 71Q111 83 91 75Q75 69 62 80Z', '#ffc637');
  path(svg, 'M56 41Q74 25 98 37Q114 46 126 37L125 43Q112 51 97 42Q77 31 57 46Z', '#ffe9a3');
  path(svg, 'M89 34Q103 38 106 41L101 90L91 87Z', '#a45618', 'none', 0, { opacity: '.42' });
  star(svg, 77, 55, 14, '#18243a');
  path(svg, 'M68 83Q77 77 93 82T119 82', 'none', ivory, 1.6, { 'stroke-dasharray': '3 3' });
  star(svg, 88, 105, 7, ivory);
}

function links(svg) {
  border(svg, 'M80 10A70 70 0 1 1 80 150A70 70 0 1 1 80 10Z', '#cdf1ff', '#399df6');
  path(svg, 'M17 80A63 63 0 0 1 143 80Z', '#132f51');
  star(svg, 80, 31, 11, ivory);
  star(svg, 80, 129, 11, ivory);
  path(svg, 'M34 51H59L53 57H31Z M29 61H49L43 67H27Z M126 109H101L107 103H129Z M131 99H111L117 93H133Z', '#65c1ff');

  const chain = node(svg, 'g', { transform: 'translate(80 80) rotate(-35)', 'stroke-linecap': 'butt' });
  const link = (d, base, highlight) => {
    path(chain, d, 'none', ink, 17);
    path(chain, d, 'none', base, 11);
    path(chain, d, 'none', highlight, 3, { transform: 'translate(0 -2)' });
  };
  link('M-31 -21H-11A21 21 0 1 1 -11 21H-31A21 21 0 1 1 -31 -21Z', '#379fff', '#9ee0ff');
  link('M31 -21H11A21 21 0 1 0 11 21H31A21 21 0 1 0 31 -21Z', '#d5edff', '#fff');
  // Weave one arc back over the other link.
  link('M-21 -21H-11A21 21 0 0 1 10 0', '#379fff', '#9ee0ff');
}

function cargo(svg) {
  border(svg, 'M80 9L142 44V116L80 151L18 116V44Z', '#a6ffe1', '#24bd9e');
  path(svg, 'M24 47L80 16L136 47L80 80Z', '#123637');
  path(svg, 'M33 57L80 32L127 57V106L80 132L33 106Z', '#19867e', ink, 6);
  path(svg, 'M33 57L80 32L127 57L80 83Z', '#8af2c8');
  path(svg, 'M33 57L80 83V132L33 106Z', '#3ac4a5');
  path(svg, 'M33 57L80 83L127 57M80 83V132', 'none', ink, 4);
  path(svg, 'M48 49L94 75V98L109 90V67L63 41Z', ivory, ink, 3);
  path(svg, 'M94 75L109 67V90L94 98Z', '#d8aa5e', ink, 3);
  path(svg, 'M42 72V100L70 116M89 117L118 101V76', 'none', '#095b58', 3);
  star(svg, 57, 93, 12, ink);
  path(svg, 'M29 112L69 134M91 134L131 112', 'none', '#8af2c8', 3, { 'stroke-dasharray': '5 5' });
}

export function missionInsignia(metric) {
  const svg = node(null, 'svg', {
    viewBox: '0 0 160 160', width: '100%', 'aria-hidden': 'true', focusable: 'false',
    'stroke-linejoin': 'round', 'stroke-linecap': 'round',
  });
  if (metric === 'captures') standard(svg);
  if (metric === 'assists') links(svg);
  if (metric === 'propRecoveries') cargo(svg);
  return svg;
}
