import React from 'react';
import crest from '../../assets/usairsoft-small-logo.png';
import './BarracksVictory.css';

// Stencil capitals drawn on an 80 by 100 grid. Keep the title identical
// across TV browsers, including when web fonts are unavailable.
const glyphs = {
  A: 'M0 100 26 0H54L80 100H55L51 83H29L34 63H47L40 34 24 100Z',
  C: 'M0 16 16 0H38V21H25V79H38V100H16L0 84ZM42 0H64L80 16V36H55V21H42ZM42 79H55V64H80V84L64 100H42Z',
  D: 'M0 0H24V100H0ZM28 0H58L80 22V78L58 100H28V79H49L55 73V27L49 21H28Z',
  I: 'M0 0H42V20H33V80H42V100H0V80H9V20H0Z',
  L: 'M0 0H25V100H0ZM29 78H70V100H29Z',
  M: 'M0 100V0H24L46 38 68 0H92V100H68V44L46 78 24 44V100Z',
  O: 'M0 16 16 0H38V21H25V79H38V100H16L0 84ZM42 0H64L80 16V84L64 100H42V79H55V21H42Z',
  R: 'M0 0H25V100H0ZM29 0H64L80 16V49L66 63 80 100H53L40 66H29V45H55V21H29Z',
  S: 'M38 0V21H25V39H64L80 55V84L64 100H42V79H55V61H16L0 45V16L16 0ZM42 0H64L80 16V29H55V21H42ZM0 71H25V79H38V100H16L0 84Z',
  T: 'M0 0H80V22H0ZM27 26H53V100H27Z',
  V: 'M0 0H25L40 67 55 0H80L54 100H26Z',
  Y: 'M0 0H27L40 34 53 0H80L53 62H27ZM27 66H53V100H27Z',
};
const widths = { I: 42, L: 70, M: 92 };

function Stencil({ word, id, top, height, gap, edge, span = 980 }) {
  let width = -gap;
  const paths = word.split('').map((letter, i) => {
    const left = width + gap;
    width = left + (widths[letter] || 80);
    return <path key={i} d={glyphs[letter]} transform={`translate(${left} 0)`} />;
  });
  return (
    <g transform={`translate(${800 - span / 2} ${top}) scale(${span / width} ${height / 100})`}>
      <defs>
        <g id={`${id}-letters`}>{paths}</g>
        <clipPath id={`${id}-clip`}>{paths}</clipPath>
      </defs>
      <use xlinkHref={`#${id}-letters`} y="4" fill={edge} stroke="#08111e" strokeWidth="2" />
      <use xlinkHref={`#${id}-letters`} y="-1" fill="white" />
      <use xlinkHref={`#${id}-letters`} fill={`url(#${id})`} />
      <g clipPath={`url(#${id}-clip)`}>
        <g transform={`scale(${width / 400} 1)`}>
          <path className="usaw-win-glint" fill="white" d="M-50 0H-8L-35 100H-77ZM-3 0H0L-27 100H-30Z" />
        </g>
      </g>
    </g>
  );
}

function Flank({ color, camo, id }) {
  return (
    <g className="usaw-win-flank">
      <path fill={color} opacity=".1" d="M0 0H160L20 140 475 900H0Z" />
      <path fill={`url(#${id}-banner)`} d="M0 150 430 900H0Z" />
      <path fill={camo ? `url(#${id}-camo)` : '#061945'} opacity={camo ? '.76' : '.35'}
        d={camo ? 'M0 150 430 900H0Z' : 'M0 240 378 900H292L0 390ZM0 480 240 900H225L0 507Z'} />
      <path fill={color} d="M0 208 397 900H371L0 252ZM0 314 333 900H326L0 326ZM0 56H240L224 72H0Z" />
      <path fill="white" d="M0 252 371 900H362L0 268ZM247 56H271L255 72H231ZM278 56H302L286 72H262Z" />
      <path fill="none" stroke={color} strokeWidth="2"
        d="M0 92H293L321 64H596M0 120 447 900M248 720 141 534H128M0 585 180 900" />
      <path className="usaw-win-streak" fill={color} d="M0 105 144 350 136 350ZM-59 210 44 392H39Z" />
    </g>
  );
}

function Wing({ color }) {
  return (
    <g className="usaw-win-wing">
      <path fill={color} d="M520 99H760V119H554ZM599 149H760V169H633Z" />
      <path fill="white" d="M560 124H760V144H594Z" />
      <path fill={color} d="M493 105 500 125 521 125 504 138 510 158 493 146 476 158 482 138 465 125 486 125Z" />
    </g>
  );
}

export default function BarracksVictory({ team }) {
  if (team !== 'camo' && team !== 'solid') return null;
  const camo = team === 'camo';
  const color = camo ? '#ffcf28' : '#429eff';
  const edge = camo ? '#876111' : '#1548a1';
  const id = `usaw-win-${team}`;
  return (
    <div className="usaw-win" data-team={team} role="status" aria-live="polite" aria-atomic="true">
      <span className="usaw-win-label">{camo ? 'Camo Victory' : 'Solid Victory'}</span>
      <svg viewBox="0 0 1600 900" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={id} x2="0" y2="1">
            <stop stopColor={camo ? '#fff799' : '#9de5ff'} />
            <stop offset=".53" stopColor={color} />
            <stop offset="1" stopColor={camo ? '#efab00' : '#327aff'} />
          </linearGradient>
          <linearGradient id={`${id}-silver`} x2="0" y2="1">
            <stop stopColor="white" />
            <stop offset=".56" stopColor="#f5f8fc" />
            <stop offset="1" stopColor="#adbed4" />
          </linearGradient>
          <linearGradient id={`${id}-banner`} x2=".5" y2="1">
            <stop stopColor={color} />
            <stop offset="1" stopColor={edge} />
          </linearGradient>
          {camo && <pattern id={`${id}-camo`} patternUnits="userSpaceOnUse" width="280" height="200">
            <path fill="#5b400d" d="M0 21H31V7H67V32H58V45H105V63H46V78H0ZM280 21H227V44H180V67H237V78H280ZM65 153H92V134H170V146H217V169H184V184H113V174H65Z" />
            <path fill="#ffe671" d="M14 99H55V86H73V107H114V122H37V139H14ZM111 15H146V9H207V25H180V36H111ZM249 144H269V185H222V166H249Z" />
            <path fill="#261e17" d="M130 91H165V80H197V101H249V120H188V110H130ZM20 167H49V184H20Z" />
          </pattern>}
        </defs>
        <Flank id={id} camo={camo} color={color} />
        <g transform="translate(1600 0) scale(-1 1)">
          <Flank id={id} camo={camo} color={color} />
        </g>
        <g className="usaw-win-crest">
          <Wing color={color} />
          <g transform="translate(1600 0) scale(-1 1)"><Wing color={color} /></g>
          <image x="695" y="34" width="210" height="202" xlinkHref={crest} />
        </g>
        <g className="usaw-win-team">
          <Stencil word={team.toUpperCase()} id={id} top={253} height={251} gap={10} edge={edge} />
        </g>
        <g className="usaw-win-result">
          <Stencil word="VICTORY" id={`${id}-silver`} top={552} height={156} span={918} gap={13} edge="#586476" />
          <path fill={color} d="M416 787H575V791H416ZM1025 787H1184V791H1025Z" />
          <text x="800" y="800" textAnchor="middle" fill="white">US AIRSOFT WORLD</text>
        </g>
      </svg>
    </div>
  );
}
