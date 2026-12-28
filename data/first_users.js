/**
 * Founding / first users seeded into TechDialect on startup.
 * Passwords are intentionally unset; users sign in via admin-issued
 * one-time login links sent over SMTP and then set their own password.
 */
export const FIRST_USERS = [
  {
    id: 3,
    username: "Rex",
    email: "timothypererat2004@gmail.com",
    role: "user",
    created_at: "2026-05-02T00:00:00.000Z",
    historical_contrib: 0,
  },
  {
    id: 4,
    username: "Ephraim Juliana",
    email: "ephraimjuliana66@gmail.com",
    role: "admin",
    created_at: "2026-05-03T00:00:00.000Z",
    historical_contrib: 0,
  },
  {
    id: 5,
    username: "Joshua",
    email: "nateriho9@gmail.com",
    role: "admin",
    created_at: "2026-05-05T00:00:00.000Z",
    historical_contrib: 0,
  },
  {
    id: 6,
    username: "IH.techsx",
    email: "mhisahosea21@gmail.com",
    role: "user",
    created_at: "2026-05-14T00:00:00.000Z",
    historical_contrib: 0,
  },
  {
    id: 7,
    username: "Johnitex",
    email: "aondoawasejohn@gmail.com",
    role: "admin",
    created_at: "2026-05-17T00:00:00.000Z",
    historical_contrib: 130,
  },
  {
    id: 8,
    username: "Bongel",
    email: "ishaqidris588@gmail.com",
    role: "user",
    created_at: "2026-07-21T00:00:00.000Z",
    historical_contrib: 0,
  },
];
