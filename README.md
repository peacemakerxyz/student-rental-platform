# PUP IskoRENT – Web-Based Rental System for PUP Students

## Objectives
A campus-only platform where verified PUP Manila students rent calculators, lab gowns, books and drafting tools from each other. Every exchange happens at an approved campus spot and is backed by photos, condition reports, a refundable deposit and versioned Terms of Service.

## Tech stack
HTML5, CSS3 (Grid, Flexbox, media queries, light/dark themes) and vanilla JavaScript. State is stored in `localStorage`. There are no frameworks and no build step.

## Features
- Student sign-up (PUP email, student ID, campus, social handle) with Terms of Service acceptance logged by version and timestamp
- Admin approval of Pending accounts to Verified
- Searchable catalog with category and availability filters
- Owner listing form (price, deposit, replacement value)
- Rental requests with dates and rental-specific terms; owner approval marks the item Rented and unlocks chat handles
- Meetup scheduling at admin-approved PUP Manila spots; handover and return logs with confirmation photo and condition report
- Payment breakdown (fee, held deposit, refund, compensation)
- Disputes (Damage, Loss, Late Return, No-Show) with handover vs. return comparison and compensation capped at replacement value
- Star ratings and reviews
- Guests can browse the catalog freely; signing in is required to request, list, schedule, pay, dispute or review
- Sign in, sign up and log out. One student account is both a renter and an owner
- Demo shortcuts in the top bar sign in as a sample account in one click: Guest, Student (Renter), Item Owner, Admin / Staff

## Project structure
```
IskoRENT/
├── index.html      (markup)
├── css/style.css   (styles)
├── js/app.js       (logic and state)
└── README.md
```

## Run locally
1. Keep the folder structure above.
2. Open `index.html` in any modern browser. No server is needed.
3. Use **Reset demo data** in the top bar to restore the sample data.

## Demo accounts (password: demo1234)
| Email | Role |
|---|---|
| miguelmgarcia@pup.edu.ph | Student (verified) |
| nickvinasoy@pup.edu.ph | Student (verified) |
| adviser@pup.edu.ph | Student (pending verification) |
| ivanavelino@pup.edu.ph | Admin / Staff |

## Suggested demo script
Renter requests an item, then switch to Owner and approve. Back as Renter, propose a spot, then Owner agrees. Renter pays, then either student logs the handover and the return. Owner settles, then both students review. For the dispute branch, file a dispute and resolve it as Admin.
