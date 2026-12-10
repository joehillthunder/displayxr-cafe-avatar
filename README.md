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

**Input:** an **Ultraleap** hand tracker (through the DisplayXR hand API: your hands become two glowing palms in front of
the glass, and a pinch taps a bean), an **Xbox controller** (the sticks move the two hands; A play · B stop · X bean shower ·
Y juggle · LB/RB lessons · D-pad pick · RT roast / breathe in · Menu say hi · View voice; bounces rumble), or the mouse / touch.

Tap any floating bean for a coffee fact. When idle, Ella starts the next lesson by herself (attract loop).

**Life size:** the page uses a DisplayXR *display rig* whose virtual display height is the canvas's real
height (`handle.displayMetrics()`), so one scene metre is one real metre. `Z` switches to *Fit* (the 27"
composition scaled to smaller screens).

Keys: `1`–`5` lessons · `6`/`J` juggle · `W` say hi · `B` bean shower · `Z` life size / fit · `V` voice · `A` attract · `H` HUD · `Space` pause

URL: `?auto` `?kiosk` `?lesson=roast` `?framing=life|fit` `?screen=27` `?mute` `?mono` `?quality=low` `?noassets`

Ella's body is the Tripo-generated model from [displayxr-ella-barista](https://github.com/joehillthunder/displayxr-ella-barista);
everything else is procedural. Original design: no real brands.
