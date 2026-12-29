import { useId } from 'react';

// Both lenses reveal a closer view of the same landscape.
export default function PortalScene() {
  const id = useId().replace(/:/g, '');
  const ref = (name: string) => 'url(#' + id + name + ')';
  const frame =
    'M63 89 Q65 72 93 69 Q154 59 205 79 Q224 86 218 113 C207 168 182 189 136 187 C86 184 65 153 63 89Z';
  return (
    <svg className="portal-scene" viewBox="0 0 500 238" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={id + 'sky'} x2="0" y2="1">
          <stop stopColor="#5fcdbf" />
          <stop offset=".61" stopColor="#fce8b9" />
          <stop offset="1" stopColor="#ff9965" />
        </linearGradient>
        <linearGradient id={id + 'rim'} x2="0.15" y2="1">
          <stop stopColor="#0b292c" />
          <stop offset=".55" stopColor="#174b45" />
          <stop offset="1" stopColor="#061f24" />
        </linearGradient>
        <path id={id + 'lens'} d={frame} />
        <clipPath id={id + 'both'}>
          <use href={'#' + id + 'lens'} />
          <use href={'#' + id + 'lens'} transform="translate(500 0) scale(-1 1)" />
        </clipPath>
        <g id={id + 'vista'}>
          <path fill={ref('sky')} d="M0 0h500v238H0z" />
          <circle cx="334" cy="111" r="39" fill="#ff7946" />
          <path
            fill="#659c88"
            d="M0 146L85 93l34 29 41-11 70 36 41-23 25 12 89-34 42 13 73-42v165H0z"
          />
          <path fill="#2b766e" d="M0 99l81 49 52-20 83 37 63-28 90 16 67-33 64 2v116H0z" />
          <path fill="#92d6bd" d="M0 155h500v83H0z" />
          <path
            stroke="#fff3c8"
            strokeWidth="3"
            strokeLinecap="round"
            d="M295 159h76m-54 8h32m-40 10h58m-38 11h14"
          />
          <path fill="#124d49" d="M0 132q69 0 148 50l82 18H0zm500 9q-55 4-122 40l-53 20h175z" />
          <path
            stroke="#153f40"
            strokeWidth="2.3"
            strokeLinecap="round"
            d="M158 93q7-3 12 3 2-8 10-8m-53 13q5-1 9 3 2-6 8-6m246-42q6-2 10 2 3-6 9-5"
          />
        </g>
      </defs>
      <circle
        cx="250"
        cy="124"
        r="109"
        stroke="currentColor"
        strokeOpacity=".23"
        strokeDasharray="1 7"
        strokeWidth="3"
      />
      <path d="M20 154Q130 235 272 177T477 74" stroke="currentColor" opacity=".22" />
      <g className="frames">
        <path
          d="M62 92L258 59Q287 54 308 71M438 92L242 59Q213 54 192 71"
          stroke="#163c3e"
          strokeWidth="10"
          strokeLinecap="round"
        />
        <path
          d="M215 106Q250 78 285 106M46 83L70 86M454 83L430 86"
          stroke="#092728"
          strokeWidth="16"
          strokeLinecap="round"
        />
        <g clipPath={ref('both')}>
          <use href={'#' + id + 'vista'} className="vista" />
          <path
            className="glint"
            d="M123 40h30L91 203H61zm41 0h8l-62 163h-8zm186 0h30l-62 163h-30zm41 0h8l-62 163h-8z"
            fill="#fff"
            opacity=".27"
          />
        </g>
        <g stroke={ref('rim')} strokeWidth="12">
          <use href={'#' + id + 'lens'} />
          <use href={'#' + id + 'lens'} transform="translate(500 0) scale(-1 1)" />
        </g>
        <path stroke="#f6ca84" strokeLinecap="round" strokeWidth="4" d="M47 83h8m390 0h8" />
      </g>
      <path
        className="spark"
        fill="currentColor"
        d="M418 13q2 22 21 23-19 2-21 23-2-21-21-23 19-1 21-23M75 176q1 15 15 16-14 1-15 16-2-15-15-16 13-1 15-16"
      />
    </svg>
  );
}
