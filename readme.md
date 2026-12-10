# mc2grab

browser tool that turns 64x64 minecraft skins into `.level` files for **grab vr** (made it so i could do it on quest/phone with no pc).

link: `https://github.io`

### what it does
- converts a 64x64 skin png into blocks
- auto detects classic (4px) vs slim (3px) arms
- extrudes the outer layer into 3d like the 3d skin layers mod
- groups each limb separately so u can rotate/pose them in the editor
- handles semi-transparent parts using grab's transparent material (greedy meshed so it stays under the 20 block cap)
- 3d preview before exporting

### how to use
upload your 64x64 skin png, mess with the scale or layer offset if u want, and hit export. then just move the `.level` file into `Android/data/com.slindev.grab/files/levels/user/` on your quest and open it in the editor.

link: **https://n7o-noob.github.io/mc2grab/**
