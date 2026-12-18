import {
  Coffee,
  CodeXml,
  Palette,
  Rocket,
  Megaphone,
  Presentation,
  Users,
  Video,
} from "lucide-react";
export const icons = [
  Users,
  CodeXml,
  Palette,
  Presentation,
  Coffee,
  Rocket,
  Megaphone,
  Video,
];
export type Room = {
  id: string;
  name: string;
  icon: number;
  public: boolean;
  expires: number;
};
export type User = { name: string; email: string };
export const owner = "davide@softmeet.local";
export const users: User[] = [{ name: "Davide Leva", email: owner }];
const hour = 3600000;
export const rooms: Room[] = [
  "Daily Standup",
  "Team Sviluppo",
  "Design Review",
  "Demo clienti",
  "Coffee Break",
  "Kickoff progetto",
].map((name, i) => ({
  name,
  id: ["day-std", "dev-ops", "des-rev", "dem-cli", "cof-brk", "pro-kit"][i],
  icon: i,
  public: i === 3 || i === 4,
  expires: [2, 3, 5].includes(i)
    ? Date.now() + [0, 0, 2, 4, 0, 8][i] * hour
    : 0,
}));
export function code() {
  return crypto
    .randomUUID()
    .slice(0, 8)
    .replace(/^(.{4})/, "$1-");
}
export function link(r: Room) {
  return location.origin + location.pathname + "#" + r.id;
}
export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}
export function active(r: Room) {
  return !r.expires || r.expires > Date.now();
}
