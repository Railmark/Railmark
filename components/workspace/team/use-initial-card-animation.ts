import { useEffect, useState } from 'react'

export function useInitialCardAnimation() {
  const [animate, setAnimate] = useState(true)

  useEffect(() => {
    const timer = setTimeout(() => setAnimate(false), 700)
    return () => clearTimeout(timer)
  }, [])

  return animate
}
