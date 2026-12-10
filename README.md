# Ella · Coffee School 3D

A **life-size** robot barista avatar for glasses-free 3D displays (built for a 27" 4K 3D monitor in a
coffee-kiosk side panel), made with the DisplayXR inline-3D SDK and three.js. It also runs in 2D in any browser.

Ella stands about 36 cm behind the glass, at true human scale, looks you in the eye (head tracking), and teaches
coffee from seed to sip while things float out in front of the screen:

| Lesson | What you see |
|---|---|
| 🫘 Beans | a coffee cherry splits open to show its two seeds; arabica vs robusta; a cloud of floating beans |
| 🔥 Roast | a bean roasts from green to French (first and second crack), next to a six-stage line-up; roast slider |
| ☕ Espresso | a double shot at 9 bar, with live pressure, time and yield, filling a glass cup with crema |
| 🥛 Milk foam | a glass jug: stretching, then a whirlpool turns big bubbles into microfoam; pour a latte-art heart |
| ♨️ Aroma | aroma ribbons and steam rise from the cup, chocolate, caramel, citrus, berry, jasmine and hazelnut tokens drift out, then the steam comes toward you |

| 🤹 Juggle | a game: bounce coffee beans off your palms in front of the glass; more beans join as your run grows (up to five), and Ella cheers you on |
| 🎮 Barista | a game: you steer Ella's hand, and the jug really sits in it (she moves like an arm; the stream falls under real gravity). Take an order (latte, cappuccino, flat white, macchiato), tip the espresso jug over the glass cup, then the milk jug: pour **high** and the milk dives under the crema, pour **low and close** and it stays on top as foam, drawing a heart (wiggle for a rosetta). Glowing lines on the cup show the target layers; Ella scores the drink and presents it |

**Input:** an **Ultraleap** hand tracker (through the DisplayXR hand API: your hands become two glowing palms in front of
the glass, and a pinch taps a bean; a ring cursor per hand reaches the lesson rail, every lesson button and the roast slider: hover and pinch to press, pinch and slide to drag; in the barista game your hand moves the jug and tipping your hand to the left pours), an **Xbox controller** (an on-screen guide in the bottom-left shows the buttons for whatever is on screen, and D-pad ◀▶ + A reaches each lesson's own buttons; the sticks move the two hands; A play · B stop · X bean shower ·
Y juggle · LB/RB lessons · D-pad pick · RT roast / breathe in · Menu say hi · View voice; bounces rumble), or the mouse / touch.

Reach out and **push the floating beans around** with your hands (or drag with the mouse); the bean nearest your fingers lights up, and a **pinch** (or a tap) opens a big "Coffee secret" explainer card while Ella tells it. When idle, Ella starts the next lesson by herself (attract loop).

**Life size:** the page uses a DisplayXR *display rig* whose virtual display height is the canvas's real
height (`handle.displayMetrics()`), so one scene metre is one real metre. `Z` switches to *Fit* (the 27"
composition scaled to smaller screens).

Keys: `1`–`5` lessons · `6`/`J` juggle · `7`/`G` barista (`Enter` next / serve) · `W` say hi · `B` bean shower · `Z` life size / fit · `V` voice · `A` attract · `H` HUD · `Space` pause

URL: `?auto` `?kiosk` `?lesson=roast` `?framing=life|fit` `?screen=27` `?mute` `?mono` `?quality=low` `?noassets`

Ella's body is the Tripo-generated model from [displayxr-ella-barista](https://github.com/joehillthunder/displayxr-ella-barista);
everything else is procedural. Original design: no real brands.
