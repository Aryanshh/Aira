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
        sage: {
          DEFAULT: "var(--sage)",
          deep: "var(--sage-deep)",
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
          emerald: "#15803D",
          "emerald-soft": "#DCFCE7",
          green: "#15803D",
          crimson: "#C62828",
          blue: "#1D4ED8",
          "blue-soft": "#DBEAFE",
        },
        "accent-amber": "var(--accent-amber)",
        "accent-emerald": "#15803D",
        "accent-green": "#15803D",
        "accent-crimson": "#C62828",
        "accent-blue": "#1D4ED8",
        "accent-coral": "#B5472F",
        "accent-lilac": "#FDEFE2",
        sos: {
          DEFAULT: "var(--sos)",
          soft: "var(--sos-soft)",
        },
        emergency: "var(--sos)",
        border: "var(--border)",
      },
      borderRadius: {
        hero: "40px",
        card: "24px",
        btn: "16px",
        input: "16px",
        control: "12px",
      },
      fontFamily: {
        sans: [
          "var(--font-nunito)",
          "var(--font-noto-sans-devanagari)",
          "sans-serif",
        ],
      },
      boxShadow: {
        soft: "0 20px 50px -12px rgba(90, 50, 30, 0.08)",
        card: "0 20px 50px -12px rgba(90, 50, 30, 0.08)",
        device: "0 20px 50px -12px rgba(90, 50, 30, 0.12)",
        glow: "0 12px 28px -6px rgba(181, 71, 47, 0.28)",
        "glow-sos": "0 12px 30px -4px rgba(198, 40, 40, 0.35)",
        xs: "0 2px 8px rgba(90, 50, 30, 0.05)",
        "2xs": "0 1px 3px rgba(90, 50, 30, 0.04)",
      },
    },
  },
  plugins: [require("@tailwindcss/forms")],
};

export default config;
