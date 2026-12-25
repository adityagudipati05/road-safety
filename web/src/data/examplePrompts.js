export const EXAMPLE_PROMPTS = [
  {
    label: '1. Ghat road: tight curve, steep gradient, unlit',
    text: 'SH hilly ghat section near Bhadrachalam, Telangana. 1.5 km, single lane 3.75 m. Curve radius 70 m, 4% superelevation, max gradient 5%. No street lights. Speed limit 50 km/h. Lots of trucks. 1 crash last year.',
  },
  {
    label: '2. Village crossing with school and two-wheelers',
    text: 'NH two-lane 7 m near Karimnagar, Telangana. 1.5 km, plain terrain. Curve radius 180 m, 3% superelevation. Village crossing with a school. Speed limit 80 km/h, v85 speed 90 km/h. 40% two wheelers. No street lights. 1 crash last year.',
  },
  {
    label: '3. Monsoon corridor with potholes',
    text: 'SH rolling terrain near Ratnagiri, Maharashtra. 2 km, two-lane 7 m. Curve radius 130 m, 5% superelevation. Annual rainfall 2000 mm, poor drainage, 6 potholes per km. Speed limit 70 km/h. 1 crash last year.',
  },
  {
    label: '4. Fog and dust corridor, high-speed freight',
    text: 'NH four-lane divided near Agra, Uttar Pradesh. 1.5 km, plain terrain. Curve radius 250 m, 3% superelevation. Fog and dust corridor. No street lights. Speed limit 100 km/h. AADT 25000. Lots of trucks. 1 crash last year.',
  },
  {
    label: '5. Rural road, tractors, village, zero treatments',
    text: 'DR rural road near Nizamabad, Telangana. 1.5 km, intermediate lane 5.5 m, plain terrain. Sharp bend, radius 90 m. Village crossing. No street lights, no chevrons, no studs, no rumble strips, no speed signs. Speed limit 50 km/h. Lots of tractors. 1 crash last year.',
  },
  {
    label: '6. Treated road (the "after" case)',
    text: 'NH two-lane 7 m near Warangal, Telangana. 1.5 km, plain terrain. Curve radius 100 m, 5% superelevation. Village crossing. Has chevrons, rumble strips and speed signs. No street lights. Speed limit 80 km/h.',
  },
  {
    label: '7. Hill road, hairpin-style curve',
    text: 'SH hilly road near Shimla, Himachal Pradesh. 1.5 km, intermediate lane 5.5 m. Curve radius 60 m, 6% superelevation, max gradient 6%. Annual rainfall 1500 mm. No street lights. Speed limit 40 km/h. Lots of trucks. 1 crash last year.',
  },
  {
    label: '8. Bad road plus what-if',
    text: 'DR near Adilabad, Telangana. 1.5 km, single lane 3.75 m, hilly terrain. Curve radius 80 m. 10 potholes per km. No street lights. Village crossing. Speed limit 50 km/h. 1 crash last year. What if I add street lights, chevrons, solar studs and speed signs, and cut the limit to 40?',
  },
  {
    label: '9. Budget planning (Rs 5 lakh)',
    text: 'SH rolling terrain near Mahabubnagar, Telangana. 2 km, two-lane 7 m. Curve radius 110 m, 3% superelevation. Village crossing with a market. No street lights. 4 potholes per km. Speed limit 70 km/h, v85 speed 80 km/h. 40% two wheelers. 1 crash last year. Budget is 5 lakh rupees.',
  },
  {
    label: '10. Night, rain, truck evaluation',
    text: 'NH two-lane 7 m near Nagpur, Maharashtra. 1.5 km, rolling terrain. Curve radius 140 m, 4% superelevation. Village crossing with a school. Speed limit 80 km/h, v85 speed 95 km/h. Camera enforcement. No street lights. Annual rainfall 1100 mm. 1 crash last year. Evaluate at night in rain for a truck.',
  },
  {
    label: '11. Off-grid corridor: stray cattle & curve bus stops',
    text: 'SH off-grid corridor near Suryapet, Telangana. 2.5 km, plain terrain, two-lane 7 m. Curve radius 160 m, 4% superelevation. Stray cattle crossing corridor. 2 informal bus stops right on the curve. No street lights. Speed limit 70 km/h. 2 crashes last year.',
  },
  {
    label: '12. Two-wheeler loose gravel & agricultural turn-offs',
    text: 'DR corridor near Khammam, Telangana. 2 km, intermediate lane 5.5 m, plain terrain. Curve radius 120 m, 3% superelevation. Village crossing. 45% two wheelers. Loose gravel near junctions and agricultural turn-offs. No street lights. Speed limit 60 km/h. 1 crash last year.',
  },
  {
    label: '13. Slow-vehicle tractors corridor across 3 villages',
    text: 'DR rural road near Kurnool, Andhra Pradesh. 3.5 km, single lane 3.75 m, rolling terrain. Curve radius 110 m. 3 villages along stretch. 18% tractors. No street lights. Speed limit 50 km/h. 4 crashes last year, 2 at night.',
  },
];
