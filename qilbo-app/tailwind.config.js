/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#FAF6EF",
        ink: "#0F1014",
        charcoal: "#161310",
        accent: { DEFAULT: "#F2620F", 50: "#FFF4EC", 100: "#FFE6D4", 600: "#D9540A" },
      },
      fontFamily: {
        display: ["Georgia", "serif"],
      },
    },
  },
  plugins: [],
};
