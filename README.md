# Hill Climb Adventure

A small original 2D hill-driving browser game built with vanilla HTML, CSS and JavaScript.

> An original homage to physics-based hill-climb games. It does not use the original game's protected characters, artwork, names, sounds, or assets.

## Play
After the GitHub Pages workflow finishes successfully, play at:
https://abduqodir-dev.github.io/hill-climb-racing/

## Run locally
Open `index.html` in a modern browser. No build step or external dependency is required.

## Controls
- Desktop: `D` / `→` accelerate, `A` / `←` brake.
- Mobile: touch and hold the on-screen GAS / BRAKE pedals.
- In the air, the same controls rotate the vehicle.
- `P` pauses the game.

## Features
- Procedural rolling terrain
- Two independent spring-damper wheel contacts
- Vehicle pitch torque, gravity and mid-air rotation control
- Fuel and coin pickups, distance, score and local best distance
- Responsive canvas and touch controls
- Pause, restart and game-over states

## Validation
The GitHub Actions workflow checks JavaScript syntax and deploys the static site to GitHub Pages. Physics parameters are an original arcade-style approximation; they still require hands-on playtesting on desktop and mobile devices.

## License and assets
All game code and visuals in this repository are original project work. No original Hill Climb Racing assets are included.
