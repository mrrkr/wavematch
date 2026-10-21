import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["-apple-system", "BlinkMacSystemFont", "SF Pro Display", "Inter", "Segoe UI", "sans-serif"],
      },
      colors: {
        spotify: "#1ed760",
        apple: "#fa2d48",
      },
      boxShadow: {
        glass: "inset 0 1px 0 0 rgba(255,255,255,0.08), 0 20px 60px -20px rgba(0,0,0,0.6)",
        glow: "0 0 40px -8px rgba(250,45,72,0.55)",
        glowGreen: "0 0 40px -8px rgba(30,215,96,0.5)",
      },
    },
  },
  plugins: [],
};
export default config;
