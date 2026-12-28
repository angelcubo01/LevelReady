import type { NextConfig } from 'next'
import { legacyB2Names } from './lib/levels'

// Demo recordings and photos live in public/demo/<level>/. Exams saved before the
// levels existed (and their exports) store the old B2 URLs, so the same files
// are also served at /demo/<name> and /intro-<part>.wav. A rewrite keeps the
// stored URL, the Range requests and the audio `src` unchanged.
const config: NextConfig = {
  async rewrites() {
    return {
      afterFiles: [
        ...legacyB2Names.flatMap(name => [
          { source: '/demo/' + name + '.wav', destination: '/demo/b2/' + name + '.wav' },
        ]),
        { source: '/demo/speaking-photos.webp', destination: '/demo/b2/speaking-photos.webp' },
        { source: '/intro-:part(\\d).wav', destination: '/demo/b2/intro-:part.wav' },
      ],
      beforeFiles: [],
      fallback: [],
    }
  },
}

export default config
