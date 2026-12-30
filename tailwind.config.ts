import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#25251f",
        paper: "#f8f7f2",
        accent: "#e65335",
        moss: "#426b52",
        line: "#e6e3da",
      },
      boxShadow: { lift: "0 16px 40px rgba(39, 37, 29, .12)" },
    },
  },
  plugins: [],
};

export default config;
