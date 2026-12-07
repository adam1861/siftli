# Siftli visual identity

## Brand idea

**Positioning:** A clear, practical freight marketplace that helps Moroccan businesses understand shipment prices and helps carriers manage truck availability.

**Tagline:** Freight that moves both ways.

The demo illustrates this idea through compatible reverse-route matching and a reduced return-price rule. It does not promise that every trip receives a return load.

**Personality:** Capable, direct, transparent, and grounded in the day-to-day realities of shipping. The identity should feel trustworthy to B2B operators without looking like legacy logistics software.

## Logo

The mark is a compact route loop: two connected legs make an abstract S, representing an outbound shipment and a productive return. The start point uses amber; the return leg uses teal. The wordmark is set in Geist Sans with a firm, lowercase treatment. The SVG in `web/public/brand/siftli-mark.svg` is the production source and should remain crisp at small sizes.

Use the mark with the wordmark on light surfaces. For dark surfaces, place the mark on a light chip and set the wordmark in white. Keep clear space around the mark equal to the endpoint dot's diameter. Do not add shadows, gradients, map pins, or truck illustrations to the logo.

## Color palette

| Token | Hex | Use |
| --- | --- | --- |
| Siftli Ink | `#12313B` | Headlines, navigation, dark surfaces, primary text |
| Route Teal | `#0B7F74` | Primary actions, selected states, links |
| Signal Teal | `#20B8A5` | Route lines, charts, decorative emphasis |
| Opportunity Amber | `#EBA13B` | Origin markers, savings, small highlights |
| Paper | `#F5F7F4` | Main page background |
| White | `#FFFFFF` | Cards and elevated surfaces |
| Slate | `#63787E` | Secondary text and metadata |
| Border | `#DCE6E3` | Dividers, input borders, card edges |
| Teal Tint | `#E4F5F1` | Positive status and match backgrounds |
| Amber Tint | `#FFF3DD` | Opportunity and attention backgrounds |

Use Ink or Route Teal for text on light surfaces. Keep Signal Teal and Opportunity Amber as accents rather than small body text. Use Ink text on amber surfaces.

## Type and interface

- **Primary typeface:** Geist Sans for interface copy and headings.
- **Numerals:** Geist Mono for distances, weights, times, and MAD amounts where tabular alignment helps.
- **Iconography:** Lucide outline icons with consistent stroke weight. Prefer functional icons over illustrations.
- **Shapes:** 12–20px corner radii, thin green-gray borders, and restrained shadows. Use route curves and compact status chips as recurring interface motifs.
- **Motion:** Short, quiet transitions for hover and selection only. Avoid animated maps or decorative motion in the MVP.
- **Accessibility:** Keep text contrast strong; never rely on teal or amber alone to communicate status.

## Voice

Use short operational language. Explain what a price includes, why a return load is suggested, and what action happens next. Avoid promises of guaranteed savings or legal route safety until they are measured and verified.

Example labels: “Suggested price”, “Compatible truck”, “Available after 15:00”.

## Implementation note

The current web app uses Inter and Geist Mono. The implemented color tokens are defined in web/src/app/globals.css; the palette above is the original brand reference. The logo source remains web/public/brand/siftli-mark.svg. The visual guidance is stable; product capability and rollout status are tracked in plan.md rather than this brand document.
