/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        surface: "#f7f7f4",
        ink: "#1f2528",
        line: "#d8ddd7",
        brand: {
          50: "#e8f7f4",
          100: "#ccece6",
          500: "#238679",
          700: "#165f58",
        },
        signal: {
          amber: "#ba7b16",
          red: "#b3261e",
          blue: "#2f6f9f",
        },
      },
      boxShadow: {
        pane: "0 1px 2px rgba(31, 37, 40, 0.08)",
      },
    },
  },
  plugins: [],
};
