import { useEffect, useState } from 'react'

const expressions = {
  welcome: 'A friendly StudyMate companion waving hello',
  encouraging: 'A friendly StudyMate companion smiling encouragingly',
  happy: 'A friendly StudyMate companion celebrating a study task',
  celebrate: 'A friendly StudyMate companion celebrating a milestone',
}

export default function StudyBuddyMascot({ mood = 'encouraging' }) {
  const [blinking, setBlinking] = useState(false)

  useEffect(() => {
    const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (motionPreference.matches) return undefined

    let timer
    let blinkTimer
    const scheduleBlink = () => {
      timer = window.setTimeout(() => {
        setBlinking(true)
        blinkTimer = window.setTimeout(() => {
          setBlinking(false)
          scheduleBlink()
        }, 120)
      }, 1900 + Math.random() * 3900)
    }
    scheduleBlink()

    return () => {
      window.clearTimeout(timer)
      window.clearTimeout(blinkTimer)
    }
  }, [])

  const expression = expressions[mood] || expressions.encouraging
  const mouth = mood === 'celebrate'
    ? 'M92 89 Q101 88 110 89 Q108 100 101 100 Q94 100 92 89Z'
    : mood === 'happy' || mood === 'welcome'
      ? 'M92 88 Q101 99 110 88'
      : 'M94 89 Q101 95 108 89'

  return (
    <svg
      className={`study-buddy-mascot study-buddy-mascot--${mood} ${blinking ? 'is-blinking' : ''}`}
      viewBox="0 0 210 210"
      role="img"
      aria-label={expression}
      xmlns="http://www.w3.org/2000/svg"
    >
      <ellipse className="mascot-ground-shadow" cx="107" cy="197" rx="47" ry="7" />
      <g className="mascot-body-group">
        <path className="mascot-neck" d="M91 108h22v24H91z" />
        <path className="mascot-shirt" d="M73 124q14-10 34-10 22 0 34 12l18 68H54z" />
        <path className="mascot-shirt-collar" d="m88 117 13 13 14-13 9 10-13 18H91l-12-18z" />
        <path className="mascot-shirt-fold" d="M102 143v49M82 153l-8 39" />
        <g className="mascot-idle-arm">
          <path className="mascot-sleeve" d="M74 130q-10 2-17 14l-13 30q-3 9 5 13 7 3 12-5l19-29" />
          <path className="mascot-skin" d="m48 174-8 14q-2 5 2 7 4 2 7-2l9-13z" />
        </g>
        <g className="mascot-wave-arm">
          <path className="mascot-sleeve" d="M130 128q12 2 17 13l8 13-13 10-13-15" />
          <path className="mascot-skin" d="m151 151 7-18 1-15q0-5 4-5t4 5l1 7 3-10q2-5 6-3 3 1 1 6l-2 9 4-6q3-4 6-2 3 2 0 7l-6 10-5 17-11 12z" />
        </g>
      </g>
      <g className="mascot-head-group">
        <path className="mascot-hair-back" d="M67 70q-7-32 10-49 14-15 39-11 29 5 33 33 2 13-5 32l-7 28H69z" />
        <path className="mascot-skin" d="M75 59q0-30 27-34 28-4 38 20l-1 35q-2 31-31 34-29-3-32-33z" />
        <path className="mascot-ear" d="M75 68q-12-7-13 5 0 10 13 12m63-17q12-7 13 5 0 10-13 12" />
        <path className="mascot-hair-fringe" d="M70 58q-5-26 13-39 16-12 37-6 19 5 24 26-9-9-20-10-10 14-34 15-8 1-20 14z" />
        <path className="mascot-hair-lock" d="M73 50q-8 29 3 48l-8 7q-13-23-8-45 2-10 13-20zm67-6q15 22 7 49l-8 9q4-27-5-44z" />
        <path className="mascot-eyebrow" d="M82 67q7-5 14 0m14 0q7-5 14 0" />
        <g className="mascot-eyes">
          <g className="mascot-eyes-open">
            <ellipse cx="89" cy="76" rx="3.1" ry="4.3" />
            <ellipse cx="117" cy="76" rx="3.1" ry="4.3" />
            <circle className="mascot-eye-glint" cx="90" cy="74.5" r="1.1" />
            <circle className="mascot-eye-glint" cx="118" cy="74.5" r="1.1" />
          </g>
          <g className="mascot-eyes-closed">
            <path d="M84 77q5 5 10 0m18 0q5 5 10 0" />
          </g>
        </g>
        <path className="mascot-nose" d="M102 77q-3 7 1 8" />
        <path className="mascot-mouth" d={mouth} />
        <path className="mascot-hair-clip" d="m133 37 7-6 6 7-7 6z" />
        <circle className="mascot-cheek" cx="81" cy="85" r="4" />
        <circle className="mascot-cheek" cx="126" cy="85" r="4" />
      </g>
      <g className="mascot-celebration-sparkles" aria-hidden="true">
        <path d="M47 61v9m-4-4h8M158 79v10m-5-5h10M48 117v7m-3.5-3.5h7" />
        <circle cx="163" cy="48" r="2" />
      </g>
    </svg>
  )
}
