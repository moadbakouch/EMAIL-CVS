/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "-apple-system", "BlinkMacSystemFont",
          '"SF Pro Text"', '"SF Pro Display"',
          '"Helvetica Neue"', "ui-sans-serif", "system-ui", "sans-serif",
        ],
      },
      colors: {
        surface: "#EBEBF0",
        ink:     "#1C1C1E",
        line:    "rgba(60,60,67,0.10)",
        brand: {
          50:  "#e8f7f4",
          100: "#cceae3",
          200: "#99d5c7",
          500: "#2aa08f",
          600: "#1e8070",
          700: "#165f58",
          800: "#0f4540",
        },
        signal: {
          amber: "#b45309",
          red:   "#dc2626",
          blue:  "#2563eb",
        },
      },
      borderRadius: {
        xl:  "12px",
        "2xl": "18px",
        "3xl": "24px",
      },
      boxShadow: {
        pane:  "0 2px 20px rgba(0,0,0,0.06), 0 1px 3px rgba(0,0,0,0.04)",
        panel: "0 4px 32px rgba(0,0,0,0.08), 0 1px 6px rgba(0,0,0,0.04)",
        float: "0 8px 40px rgba(0,0,0,0.12), 0 2px 8px rgba(0,0,0,0.06)",
      },
    },
  },
  plugins: [],
};
