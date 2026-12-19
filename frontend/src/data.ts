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
  organizer?: string;
  scheduled?: number;
  daily?: boolean;
  restricted?: boolean;
  denied?: boolean;
  version?: number;
  recipients?: string[];
  expires: number;
};
export type User = { name: string; email: string; admin?: boolean };
export function link(r: Room) {
  return location.origin + "/" + r.id;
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
