import { memo, useId } from 'react'

// The cover is decorative and stays legible without loading a team image.
export const SidebarCover = memo(function SidebarCover() {
  const id = useId()
  const sky = 'color-mix(in oklab, var(--accent) 68%, #d1e4fa)'
  const light = 'var(--illustration-sun, #ffe4b6)'
  const hills = 'color-mix(in oklab, var(--accent) 52%, #142b3f)'
  const pine = 'color-mix(in oklab, var(--accent) 34%, #122938)'
  const dark = 'color-mix(in oklab, var(--accent) 16%, #0c1c2c)'
  return (
    <svg aria-hidden="true" viewBox="0 0 520 180" className="block w-full rounded-[var(--workspace-radius)]">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={sky} /><stop offset=".64" stopColor={light} /><stop offset="1" stopColor={sky} />
        </linearGradient>
        <path id={id + 'tree'} d="M0 -23L-4 -12H-2L-5 -7H-3L-6 0H6L3 -7H5L2 -12H4Z" />
      </defs>
      <path fill={`url(#${id})`} d="M0 0h520v180H0z" />
      <circle fill="#fff9d6" cx="337" cy="62" r="27" />
      <path fill="#fffbea" opacity=".65" d="M150 48l80 -6 26 2 44 -1zM320 59l56 -3 18 1 -19 2zM92 28l59 -2 17 2z" />
      <path fill={hills} opacity=".35" d="M0 72L82 53 133 61 193 43 222 49 267 73 284 72 310 83 345 76 429 43 465 54 520 39V148H0Z" />
      <path fill={hills} opacity=".65" d="M0 35L32 28 74 42 121 74 155 81 238 96 271 115 320 93 351 88 411 60 445 57 495 35 520 45V147H0Z" />
      <path fill={pine} d="M0 32L37 45 71 53 137 103 161 108 212 136 260 149 180 180H0Z" />
      <path fill="none" stroke="#fff5dd" strokeWidth="1.5" opacity=".7" d="M230 149h80m-53 5h34m-78 4h61m-46 4h24m33 3h29m-105 4h36m8 5h27" />
      <g fill={dark}>
        <path d="M10 109h500v7H10z" />
        {Array.from({ length: 7 }, (_, i) => <path key={i} d={`M${45+i*65} 115h65v70h-4l-2 -27c-1 -47 -52 -47 -53 0l-2 27h-4z`} />)}
      </g>
      <g stroke={dark} fill="none"><path d="M69 86H408" />
        {Array.from({ length: 5 }, (_, i) => <path key={i} d={`M${108+i*65} 109V79h14m-14 6 10 -6`} />)}
      </g>
      <g transform="translate(105 94)">
        <path fill={dark} d="M0 7h186v9H0z" />
        {Array.from({ length: 4 }, (_, i) => <g key={i} transform={`translate(${i*46} 0)`}>
          <path fill="#fffaf1" d="M0 0h45v13H0z" /><path fill="#354056" d="M2 3h41v4H2z" />
        </g>)}
        <path fill="#fffaf1" d="M184 0h24q10 0 25 12l-5 2h-44z" /><path fill="#354056" d="M186 3h19v4h-19zM210 2l8 1 7 4h-7z" />
        <path stroke="#ce5637" strokeWidth="2" d="M0 10h228" />
      </g>
      <path fill={pine} d="M520 10L470 30 449 61 414 72 363 99 339 128 260 180H520Z" />
      <path fill={dark} d="M0 59l70 27 41 30 77 64H0ZM520 57l-40 23 -19 33 -82 39 -56 28h197z" />
      {Array.from({ length: 24 }, (_, n) => {
        const scale = 1.6 + Math.sin(n * 74) * .9
        return <g key={n} fill={dark}>
          <use href={`#${id}tree`} transform={`translate(${6*n} ${76+n*3}) scale(${scale})`} />
          <use href={`#${id}tree`} transform={`translate(${520-6*n} ${80+n*4}) scale(${scale})`} />
        </g>
      })}
      <path d="M232 30q5 -1 8 3 3 -4 8 -4m5 -9q4 -1 6 2 2 -3 6 -3" fill="none" stroke={dark} strokeWidth="2" />
    </svg>
  )
})
