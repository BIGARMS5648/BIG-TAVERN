# 화풍 시험 프롬프트 (0단계)

카드 500장을 만들기 전에 화풍을 먼저 확정하기 위한 시험입니다.
같은 카드 3장을 화풍 3가지로 만들어 보고, 마음에 드는 화풍 하나를 골라 주세요.

- 만들 그림: 9장 (화풍 3가지 × 카드 3장)
- 생성 한도가 빠듯하면 **A1, B1, C1 세 장만** 만들어도 고를 수 있습니다.

## 만드는 방법

1. ChatGPT에서 **새 대화**를 엽니다. (그림마다 새 대화를 쓰면 앞 그림의 화풍이 섞이지 않습니다. 번거로우면 화풍 하나당 대화 하나도 괜찮습니다.)
2. 아래 회색 상자 하나를 통째로 복사해 붙여넣고 보냅니다. 상자 하나가 그림 한 장입니다.
3. 나온 그림을 저장하고 파일 이름을 상자 제목의 기호로 바꿉니다. 예: `A1.png`
4. 마음에 안 드는 그림은 같은 프롬프트로 한두 번 더 만들어 보세요. 화풍의 평균적인 느낌을 보는 것이 목적입니다.

## 고르는 기준

- **묵직함**: 가볍거나 아기자기하지 않고 무게감이 있는가
- **작게 봐도 읽히는가**: 그림을 엄지손톱 크기로 줄여도 무엇인지 알아볼 수 있는가 (손패에서는 카드가 작게 보입니다)
- **한 세트로 보이는가**: 같은 화풍의 세 장(인물, 괴물, 장면)이 한 게임의 카드처럼 보이는가
- **뭉개진 곳이 없는가**: 손가락, 얼굴, 장비의 세부가 어색하지 않은가

## 답하는 방법

- 채팅에 화풍 기호만 적어 주시면 됩니다. 예: `B`
- 조정도 가능합니다. 예: `A인데 색을 더 어둡게`, `B와 C의 중간`
- 그림을 채팅에 붙여 주시면 제가 보고 프롬프트 문구를 다듬습니다.
- 고른 화풍의 그림은 실제 카드 그림으로 그대로 쓰므로 아래 폴더에 올려 주세요. (링크를 열어 파일을 끌어다 놓고 **Commit changes**)
  - https://github.com/bigarms5648/big-tavern/upload/claude/lucid-gates-1c1gf6/incoming-assets/style-test

## 시험 카드 3장

| 번호 | 카드 | 보는 점 |
|---|---|---|
| 1 | 떠돌이 발명가 (톱니 공방, 손님) | 인물의 얼굴과 손, 땜장이 느낌, 금속과 가죽 |
| 2 | 묘지기 기사 (무덤 가문, 손님) | 괴물, 어둡고 차가운 분위기 |
| 3 | 안전밸브 파열 (톱니 공방, 함정) | 인물 없는 장면, 증기와 불꽃 |

---

## 화풍 A: 사실적 회화풍

묵직하고 사실적인 유화 느낌입니다. 붓 자국이 보이고, 빛과 그림자의 대비가 강합니다.

### A1 떠돌이 발명가

```text
Create an image in landscape 3:2 aspect ratio.

STYLE: High-end trading card game illustration. Realistic digital oil painting with visible, confident brushwork. Grounded, believable anatomy and materials. Cinematic dramatic lighting from a single strong key light with deep shadows. Rich but controlled colour palette. Atmospheric depth, with a softer, looser painted background and the finest detail on the focal subject. Weighty, serious tone.

SUBJECT: A weathered travelling dwarf inventor in his fifties, stocky and broad-shouldered, with a braided grey beard, a soot-stained leather apron and brass goggles pushed up on his forehead. On his back he carries a towering brass-and-oak backpack workshop crammed with tools, coiled copper pipes and a small smoking chimney. He holds up a heavy spiral drill attachment in one thick gloved hand and inspects it with a proud, crooked grin. Background: a rainy crossroads at dusk, with a warmly lit tavern far behind him.

WORLD: An original fantasy world of crossroads taverns, guilds and steam-and-clockwork workshops. Late-medieval fantasy with early steam technology. Brass, copper, oak, leather, candlelight and furnace light. No modern objects.

COMPOSITION: One clear focal subject, centred, fully inside the middle 70% of the image, with background visible on every side. Waist-up medium shot from a slightly low angle to give a sense of weight. The illustration fills the whole image edge to edge.

RULES: No text, letters, numbers, logos, watermark or signature. No border, frame, card layout or user interface. Hands and tools anatomically correct. Avoid over-smooth airbrushed surfaces and cluttered, meaningless ornament.
```

### A2 묘지기 기사

```text
Create an image in landscape 3:2 aspect ratio.

STYLE: High-end trading card game illustration. Realistic digital oil painting with visible, confident brushwork. Grounded, believable anatomy and materials. Cinematic dramatic lighting from a single strong key light with deep shadows. Rich but controlled colour palette. Atmospheric depth, with a softer, looser painted background and the finest detail on the focal subject. Weighty, serious tone.

SUBJECT: An undead knight guarding a family crypt: a tall skeleton in dented, moss-flecked dark iron plate armour with a tattered burgundy cloak. Pale blue soul-fire glows inside the helmet and behind the ribcage. Both gauntleted hands rest on the pommel of a huge notched greatsword planted point-down in the ground. Background: a foggy moonlit graveyard with leaning headstones and a dark crypt doorway.

WORLD: An original fantasy world of crossroads taverns, guilds and steam-and-clockwork workshops. Late-medieval fantasy with early steam technology. No modern objects.

COMPOSITION: One clear focal subject, centred, fully inside the middle 70% of the image, with background visible on every side. Knee-up medium shot from a slightly low angle to give a sense of weight. The illustration fills the whole image edge to edge.

RULES: No text, letters, numbers, logos, watermark or signature. No border, frame, card layout or user interface. Armour and bones structurally correct. Avoid over-smooth airbrushed surfaces and cluttered, meaningless ornament.
```

### A3 안전밸브 파열

```text
Create an image in landscape 3:2 aspect ratio.

STYLE: High-end trading card game illustration. Realistic digital oil painting with visible, confident brushwork. Grounded, believable materials. Cinematic dramatic lighting from a single strong key light with deep shadows. Rich but controlled colour palette. Atmospheric depth, with a softer, looser painted background and the finest detail on the focal subject. Weighty, serious tone.

SUBJECT: No characters. A close view of a riveted copper boiler in a dark workshop at the exact instant its brass safety valve blows off. A violent jet of white scalding steam and orange sparks erupts diagonally across the image, the valve cap spins away through the air, and a pressure gauge shows its needle jammed against the red end of the dial. The gauge face has plain tick marks only, with no numerals. Pipes shake loose, and a warm furnace glow lights the scene from below.

WORLD: An original fantasy world of crossroads taverns, guilds and steam-and-clockwork workshops. Late-medieval fantasy with early steam technology. Brass, copper, oak and furnace light. No modern objects.

COMPOSITION: One clear focal point (the bursting valve), centred, fully inside the middle 70% of the image, with background visible on every side. The illustration fills the whole image edge to edge.

RULES: No text, letters, numbers, logos, watermark or signature. No border, frame, card layout or user interface. Avoid over-smooth airbrushed surfaces and cluttered, meaningless ornament.
```

---

## 화풍 B: 과장된 손그림풍

형태를 크게 과장하고 색이 선명한 손그림 느낌입니다. 덩어리가 굵고 윤곽이 또렷합니다.

### B1 떠돌이 발명가

```text
Create an image in landscape 3:2 aspect ratio.

STYLE: Stylized hand-painted fantasy game illustration. Bold, exaggerated proportions and chunky, readable shapes: oversized hands, shoulders and tools. A strong, clear silhouette. Saturated, vivid colours with warm light and cool shadows. Thick painterly brush strokes, simplified clean forms and crisp highlights on the edges. Heroic and powerful, with sturdy heavy forms. Not cute, not chibi.

SUBJECT: A weathered travelling dwarf inventor in his fifties, stocky and broad-shouldered, with a braided grey beard, a soot-stained leather apron and brass goggles pushed up on his forehead. On his back he carries a towering brass-and-oak backpack workshop crammed with tools, coiled copper pipes and a small smoking chimney. He holds up a heavy spiral drill attachment in one thick gloved hand and inspects it with a proud, crooked grin. Background: a rainy crossroads at dusk, with a warmly lit tavern far behind him.

WORLD: An original fantasy world of crossroads taverns, guilds and steam-and-clockwork workshops. Late-medieval fantasy with early steam technology. Brass, copper, oak, leather, candlelight and furnace light. No modern objects.

COMPOSITION: One clear focal subject, centred, fully inside the middle 70% of the image, with background visible on every side. Waist-up medium shot from a slightly low angle to give a sense of weight. The illustration fills the whole image edge to edge.

RULES: No text, letters, numbers, logos, watermark or signature. No border, frame, card layout or user interface. Hands and tools anatomically correct. Avoid glossy plastic surfaces and cluttered, meaningless ornament.
```

### B2 묘지기 기사

```text
Create an image in landscape 3:2 aspect ratio.

STYLE: Stylized hand-painted fantasy game illustration. Bold, exaggerated proportions and chunky, readable shapes: oversized gauntlets, shoulder plates and weapon. A strong, clear silhouette. Saturated, vivid colours with warm light and cool shadows. Thick painterly brush strokes, simplified clean forms and crisp highlights on the edges. Menacing and powerful, with sturdy heavy forms. Not cute, not chibi.

SUBJECT: An undead knight guarding a family crypt: a tall skeleton in dented, moss-flecked dark iron plate armour with a tattered burgundy cloak. Pale blue soul-fire glows inside the helmet and behind the ribcage. Both gauntleted hands rest on the pommel of a huge notched greatsword planted point-down in the ground. Background: a foggy moonlit graveyard with leaning headstones and a dark crypt doorway.

WORLD: An original fantasy world of crossroads taverns, guilds and steam-and-clockwork workshops. Late-medieval fantasy with early steam technology. No modern objects.

COMPOSITION: One clear focal subject, centred, fully inside the middle 70% of the image, with background visible on every side. Knee-up medium shot from a slightly low angle to give a sense of weight. The illustration fills the whole image edge to edge.

RULES: No text, letters, numbers, logos, watermark or signature. No border, frame, card layout or user interface. Armour and bones structurally correct. Avoid glossy plastic surfaces and cluttered, meaningless ornament.
```

### B3 안전밸브 파열

```text
Create an image in landscape 3:2 aspect ratio.

STYLE: Stylized hand-painted fantasy game illustration. Bold, exaggerated, chunky and readable shapes. A strong, clear silhouette. Saturated, vivid colours with warm light and cool shadows. Thick painterly brush strokes, simplified clean forms and crisp highlights on the edges. Powerful, with sturdy heavy forms. Not cute.

SUBJECT: No characters. A close view of a riveted copper boiler in a dark workshop at the exact instant its brass safety valve blows off. A violent jet of white scalding steam and orange sparks erupts diagonally across the image, the valve cap spins away through the air, and a pressure gauge shows its needle jammed against the red end of the dial. The gauge face has plain tick marks only, with no numerals. Pipes shake loose, and a warm furnace glow lights the scene from below.

WORLD: An original fantasy world of crossroads taverns, guilds and steam-and-clockwork workshops. Late-medieval fantasy with early steam technology. Brass, copper, oak and furnace light. No modern objects.

COMPOSITION: One clear focal point (the bursting valve), centred, fully inside the middle 70% of the image, with background visible on every side. The illustration fills the whole image edge to edge.

RULES: No text, letters, numbers, logos, watermark or signature. No border, frame, card layout or user interface. Avoid glossy plastic surfaces and cluttered, meaningless ornament.
```

---

## 화풍 C: 잉크 외곽선 카툰 렌더풍

짙은 잉크 외곽선과 단계가 나뉜 명암, 따뜻한 테두리 빛을 씁니다. 그래픽 노블 느낌입니다.

### C1 떠돌이 발명가

```text
Create an image in landscape 3:2 aspect ratio.

STYLE: Premium cel-shaded fantasy illustration in a mature graphic-novel look. Confident dark ink outlines of varying weight. Two-to-three-step toon shading with soft ramps between the steps. Flat graphic colour areas with a few painted texture accents. A warm rim light separates the subject from a darker, simplified background. Heavy, solid forms. Not cute, not chibi, not anime.

SUBJECT: A weathered travelling dwarf inventor in his fifties, stocky and broad-shouldered, with a braided grey beard, a soot-stained leather apron and brass goggles pushed up on his forehead. On his back he carries a towering brass-and-oak backpack workshop crammed with tools, coiled copper pipes and a small smoking chimney. He holds up a heavy spiral drill attachment in one thick gloved hand and inspects it with a proud, crooked grin. Background: a rainy crossroads at dusk, with a warmly lit tavern far behind him.

WORLD: An original fantasy world of crossroads taverns, guilds and steam-and-clockwork workshops. Late-medieval fantasy with early steam technology. Brass, copper, oak, leather, candlelight and furnace light. No modern objects.

COMPOSITION: One clear focal subject, centred, fully inside the middle 70% of the image, with background visible on every side. Waist-up medium shot from a slightly low angle to give a sense of weight. The illustration fills the whole image edge to edge.

RULES: No text, letters, numbers, logos, watermark or signature. No border, frame, card layout, comic panels, speech bubbles or user interface. Hands and tools anatomically correct. Avoid cluttered, meaningless ornament.
```

### C2 묘지기 기사

```text
Create an image in landscape 3:2 aspect ratio.

STYLE: Premium cel-shaded fantasy illustration in a mature graphic-novel look. Confident dark ink outlines of varying weight. Two-to-three-step toon shading with soft ramps between the steps. Flat graphic colour areas with a few painted texture accents. A cold rim light separates the subject from a darker, simplified background. Heavy, solid forms. Not cute, not chibi, not anime.

SUBJECT: An undead knight guarding a family crypt: a tall skeleton in dented, moss-flecked dark iron plate armour with a tattered burgundy cloak. Pale blue soul-fire glows inside the helmet and behind the ribcage. Both gauntleted hands rest on the pommel of a huge notched greatsword planted point-down in the ground. Background: a foggy moonlit graveyard with leaning headstones and a dark crypt doorway.

WORLD: An original fantasy world of crossroads taverns, guilds and steam-and-clockwork workshops. Late-medieval fantasy with early steam technology. No modern objects.

COMPOSITION: One clear focal subject, centred, fully inside the middle 70% of the image, with background visible on every side. Knee-up medium shot from a slightly low angle to give a sense of weight. The illustration fills the whole image edge to edge.

RULES: No text, letters, numbers, logos, watermark or signature. No border, frame, card layout, comic panels, speech bubbles or user interface. Armour and bones structurally correct. Avoid cluttered, meaningless ornament.
```

### C3 안전밸브 파열

```text
Create an image in landscape 3:2 aspect ratio.

STYLE: Premium cel-shaded fantasy illustration in a mature graphic-novel look. Confident dark ink outlines of varying weight. Two-to-three-step toon shading with soft ramps between the steps. Flat graphic colour areas with a few painted texture accents. A warm rim light separates the focal object from a darker, simplified background. Heavy, solid forms. Not cute, not anime.

SUBJECT: No characters. A close view of a riveted copper boiler in a dark workshop at the exact instant its brass safety valve blows off. A violent jet of white scalding steam and orange sparks erupts diagonally across the image, the valve cap spins away through the air, and a pressure gauge shows its needle jammed against the red end of the dial. The gauge face has plain tick marks only, with no numerals. Pipes shake loose, and a warm furnace glow lights the scene from below.

WORLD: An original fantasy world of crossroads taverns, guilds and steam-and-clockwork workshops. Late-medieval fantasy with early steam technology. Brass, copper, oak and furnace light. No modern objects.

COMPOSITION: One clear focal point (the bursting valve), centred, fully inside the middle 70% of the image, with background visible on every side. The illustration fills the whole image edge to edge.

RULES: No text, letters, numbers, logos, watermark or signature. No border, frame, card layout, comic panels, speech bubbles or user interface. Avoid cluttered, meaningless ornament.
```

---

## 화풍을 고른 다음

1. 고른 화풍으로 **카드 틀 후보 프롬프트**를 드립니다. (손님, 주문, 함정, 장비 틀과 카드 뒷면)
2. 올려 주신 그림과 틀로 실제 카드 한 장과 대전 화면 일부를 조립해 스크린샷으로 보여 드립니다.
3. 확정되면 1단계 카드 60장의 프롬프트 파일을 드립니다.
