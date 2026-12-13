import colors from 'tailwindcss/colors'

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      // Semantic colours. Values live in src/index.css as CSS variables
      // (light on :root, dark on html.dark), so a restyle is a token change.
      colors: {
        // Tailwind's cool blue-gray, swapped for a true neutral gray so
        // the app reads as BFC Production black and white.
        gray: colors.neutral,
        frame: 'var(--frame)',
        page: 'var(--page)',
        surface: 'var(--surface)',
        ink: {
          DEFAULT: 'var(--ink)',
          muted: 'var(--ink-muted)',
        },
        line: 'var(--line)',
        accent: {
          DEFAULT: 'var(--accent)',
          hover: 'var(--accent-hover)',
          ink: 'var(--accent-ink)',
        },
      },
    },
  },
  plugins: [],
}

