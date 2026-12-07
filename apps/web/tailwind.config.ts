import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontSize: {
        "3xs": ["0.625rem", { lineHeight: "0.75rem" }],
        "2xs": ["0.6875rem", { lineHeight: "0.875rem" }],
      },
      colors: {
        background: "var(--bg)",
        "bg-app": "var(--bg)",
        surface: {
          DEFAULT: "var(--surface)",
          elevated: "var(--surface-elevated)",
          soft: "var(--surface-soft)",
          muted: "var(--surface-muted)",
        },
        "surface-elevated": "var(--surface-elevated)",
        "surface-muted": "var(--surface-muted)",
        text: {
          DEFAULT: "var(--text)",
          main: "var(--text)",
          primary: "var(--text-primary)",
          secondary: "var(--text-secondary)",
          muted: "var(--text-muted)",
        },
        "text-primary": "var(--text-primary)",
        "text-secondary": "var(--text-secondary)",
        "text-muted": "var(--text-muted)",
        primary: {
          DEFAULT: "var(--primary)",
          soft: "var(--primary-soft)",
          hover: "var(--primary-hover)",
        },
        secondary: {
          DEFAULT: "var(--secondary)",
          soft: "var(--secondary-soft)",
        },
        warning: {
          DEFAULT: "var(--warning)",
          bg: "var(--warning-bg)",
        },
        accent: {
          lilac: "var(--accent-lilac)",
          coral: "var(--accent-coral)",
          amber: "var(--accent-amber)",
          "amber-soft": "var(--accent-amber-soft)",
          emerald: "var(--accent-emerald)",
          "emerald-soft": "var(--accent-emerald-soft)",
          green: "#15803D",
          crimson: "#C62828",
          blue: "var(--accent-blue)",
          "blue-soft": "var(--accent-blue-soft)",
        },
        "accent-amber": "var(--accent-amber)",
        "accent-emerald": "var(--accent-emerald)",
        "accent-green": "#15803D",
        "accent-crimson": "#C62828",
        "accent-blue": "var(--accent-blue)",
        "accent-coral": "var(--accent-coral)",
        "accent-lilac": "var(--accent-lilac)",
        media: {
          deep: "var(--media-deep)",
          mid: "var(--media-mid)",
        },
        sos: {
          DEFAULT: "var(--sos)",
          soft: "var(--sos-soft)",
        },
        emergency: "var(--sos)",
        border: "var(--border)",
      },
      borderRadius: {
        card: "16px",
        btn: "12px",
        input: "12px",
        control: "8px",
      },
      fontFamily: {
        sans: [
          "system-ui",
          "-apple-system",
          "BlinkMacSystemFont",
          "\"Segoe UI\"",
          "var(--font-nunito)",
          "var(--font-noto-sans-devanagari)",
          "sans-serif",
        ],
      },
      boxShadow: {
        soft: "0 1px 2px rgba(41, 37, 36, 0.05)",
        card: "0 2px 8px rgba(41, 37, 36, 0.04)",
        device:
          "0 20px 25px -5px rgba(48, 24, 96, 0.25), 0 8px 10px -6px rgba(48, 24, 96, 0.25)",
        glow: "0 12px 28px rgba(48, 24, 96, 0.22)",
        "glow-sos": "0 0 28px rgba(198, 40, 40, 0.35)",
        xs: "0 1px 2px rgba(41, 37, 36, 0.05)",
        "2xs": "0 1px 1px rgba(41, 37, 36, 0.03)",
      },
    },
  },
  plugins: [require("@tailwindcss/forms")],
};

export default config;
