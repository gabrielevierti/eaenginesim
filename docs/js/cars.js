// Well-known cars. Bore, stroke, compression ratio, red line, power and torque are the published figures;
// everything a maker does not publish (cams, ducts, turbo sizes) is worked out by tools/fit-cars.mjs until the simulated
// engine gives the declared power and torque. The results are in cars.fit.js.
//
// To add a car: add a line here, run `node tools/fit-cars.mjs <id>` and then `node tools/make-cars.mjs`.
// Names and brands belong to their owners and are used only to say which engine it is.
import { FIT } from './cars.fit.js';
import { layoutById, evenFire } from './layouts.js';

const pair = (a, off) => a.flatMap(x => [x, (((x + off) % 720) + 720) % 720]);
const I3 = [0, 480, 240], I5 = evenFire(5, [1, 5, 2, 3, 4]), I6 = evenFire(6, [1, 5, 3, 6, 2, 4]), I8 = evenFire(8, [1, 6, 2, 5, 8, 3, 7, 4]);
// layouts that are not in the general list
const SPECIAL = {
  'i2-360': { kind: 'I', n: 2, v: 0, fire: [0, 360], name: '360° twin' },
  'v6-90': { kind: 'V', n: 6, v: 90, fire: evenFire(6, [1, 2, 3, 4, 5, 6]), name: '90° V6' },
  'v6-120': { kind: 'V', n: 6, v: 120, fire: pair(I3, -120), name: '120° V6' },
  'v6-80': { kind: 'V', n: 6, v: 80, fire: pair(I3, -80), name: '80° V6, uneven firing' },
  'v6-75': { kind: 'V', n: 6, v: 75, fire: evenFire(6, [1, 2, 3, 4, 5, 6]), name: '75° V6' },
  'v6-90u': { kind: 'V', n: 6, v: 90, fire: pair(I3, -90), name: '90° V6, uneven firing' },
  'v10-90': { kind: 'V', n: 10, v: 90, fire: pair(I5, -90), name: '90° V10, uneven firing' },
  'v10-68': { kind: 'V', n: 10, v: 68, fire: pair(I5, -68), name: '68° V10' },
  'v12-65': { kind: 'V', n: 12, v: 65, fire: pair(I6, 300), name: '65° V12' },
  'v12-75': { kind: 'V', n: 12, v: 75, fire: pair(I6, -75), name: '75° V12, uneven firing' },
  'f12': { kind: 'V', n: 12, v: 180, fire: pair(I6, 180), name: '180° V12' },
  'i4v': { kind: 'I', n: 4, v: 0, fire: evenFire(4, [1, 3, 4, 2]), name: 'Narrow V4 (here as an inline 4)' },
  'i8': { kind: 'I', n: 8, v: 0, fire: I8, name: 'Inline 8' },
  'v10-90e': { kind: 'V', n: 10, v: 90, fire: pair(I5, -72), name: '90° V10' },
  'v16': { kind: 'V', n: 16, v: 90, fire: pair(I8, 315), name: '90° V16' },
  'v16-135': { kind: 'V', n: 16, v: 135, fire: pair(I8, 135), name: '135° V16' },
  // racing motorcycles. The gaps between the bangs are what tells them apart: evenly spread they scream, close together they growl and the tyre can breathe
  'v4-twin': { kind: 'V', n: 4, v: 90, fire: [0, 90, 0, 90], name: '90° V4, fires in pairs' },
  'v4-bang': { kind: 'V', n: 4, v: 90, fire: [0, 90, 180, 270], name: '90° V4, big bang' },
  'v4-even': { kind: 'V', n: 4, v: 90, fire: [0, 450, 180, 270], name: '90° V4, screamer' },
  'v4-78': { kind: 'V', n: 4, v: 78, fire: [0, 438, 180, 258], name: '78° V4, screamer' },
  'v4-86': { kind: 'V', n: 4, v: 86, fire: [0, 86, 286, 372], name: '86° V4' },
  'v4-86e': { kind: 'V', n: 4, v: 86, fire: [0, 446, 180, 266], name: '86° V4, screamer' },
  // three cylinders in front, two behind. The two outer pairs share a crank throw and the middle one stands where it cancels their shaking: at 75.5° there is exactly one such place
  'v4-65': { kind: 'V', n: 4, v: 65, fire: [0, 65, 180, 245], name: '65° V4' },
  'v2-75': { kind: 'V', n: 2, v: 75, fire: [0, 435], name: '75° V-twin' },
  'v5': { kind: 'V', n: 5, v: 75.5, fire: [0, 75.5, 255.5, 435.5, 360], name: '75.5° V5' },
  'w12': { kind: 'V', n: 12, v: 72, fire: pair(I6, 300), name: 'W12 (here as a V12)' },
  'w16': { kind: 'V', n: 16, v: 90, fire: pair(I8, 315), name: 'W16 (here as a V16)' },
};

// id | brand | model | year | class | layout | bore stroke compression redline | PS@rpm | Nm@from-to | kg km/h | options | parameters
// Not published, so estimated here: bore and stroke of the Bugatti Tourbillon and of the Aston Martin Valkyrie, and the speed at which the Tourbillon has its torque.
// Estimated as well, because the teams never published them: the figures of the Formula 1 engines from 1992 on, above all those of the Mercedes W11 without its electric motors.
// Some slow engines (byHand), small ones and old ones above all, were matched apart, with a narrow throat, a rich mixture and a lot of friction: their numbers are all in the last column.
// Estimated too: most of the MotoGP bikes, because the teams keep their figures to themselves. Published are the bores, strokes, power and torque of the Honda V5,
// the power of the RC212V, bore and stroke of the Kawasaki, the Aprilia Cube and the 1000 cc Ducati, and the firing orders of the Honda V5 (from its angle), the Ducati GP4 and the Yamaha and Suzuki in line.
// class: s supercar, p sporty, d everyday, c classic, r racing, b road motorcycle, m MotoGP (bike=1: two wheels, see carFrom in car.js). options: air, boost (bar, a first guess), fuel, heads, exhaust, place (rear, mid),
// box (dct, auto, amt, seq; a lever unless said), style (0 calm .. 1 racing, when power per litre says the wrong thing), and for the road: drive (rwd unless said), front (share of the weight on the front wheels), cvt, grip (of the tyres, when the class says the wrong thing), down (downforce area, m2)
const TABLE = `
ferrari-812-superfast|Ferrari|812 Superfast|2017|s|v12-65|94 78 13.6 8900|800@8500|718@7000|1630 340||idle=950 vvt=25 gears=7
ferrari-458-italia|Ferrari|458 Italia|2009|s|v8f|94 81 12.5 9000|570@9000|540@6000|1485 325|place=mid|idle=1000 vvt=25 gears=7
ferrari-488-gtb|Ferrari|488 GTB|2015|s|v8f|86.5 83 9.4 8000|670@8000|760@3000-6000|1475 330|place=mid air=turbo boost=1.2|idle=950 gears=7
ferrari-laferrari|Ferrari|LaFerrari (V12)|2013|s|v12-65|94 75.2 13.5 9250|800@9000|700@6750|1585 350|front=0.42 down=0.9|idle=950 vvt=25 gears=7
ferrari-enzo|Ferrari|Enzo|2002|s|v12-65|92 75.2 11.2 8200|660@7800|657@5500|1365 350|front=0.43 down=0.8|idle=950 vvt=25
ferrari-f40|Ferrari|F40|1987|c|v8f|82 69.5 7.7 7750|478@7000|577@4000|1254 324|place=mid air=turbo boost=1.1|idle=1000 cat=0 gears=5
ferrari-testarossa|Ferrari|Testarossa|1984|c|f12|82 78 9.3 6800|390@6300|490@4500|1506 290|front=0.41|idle=950 gears=5
ferrari-250-gto|Ferrari|250 GTO|1962|c|v12|73 58.8 9.7 8000|300@7500|294@5500|880 280|heads=2|idle=1000 itb=1 cat=0 gears=5
ferrari-f2004|Ferrari|F2004 (Formula 1)|2004|r|v10-90|98 39.75 13 18800|865@18300|360@15000|605 340|place=mid exhaust=open down=4.5|idle=4500 itb=1 cat=0 gears=7
ferrari-360-modena|Ferrari|360 Modena|1999|s|v8f|85 79 11 8500|400@8500|373@4750|1390 295|place=mid|idle=1000 vvt=25
ferrari-f430|Ferrari|F430|2004|s|v8f|92 81 11.3 8600|490@8500|465@5250|1450 315|place=mid|idle=1000 vvt=25
ferrari-f355|Ferrari|F355|1994|c|v8f|85 77 11 8500|380@8250|363@6000|1350 295|place=mid|idle=1000 itb=1
ferrari-f8-tributo|Ferrari|F8 Tributo|2019|s|v8f|86.5 83 9.6 8000|720@7800|770@3250|1435 340|place=mid air=turbo boost=1.3|idle=950 gears=7
ferrari-296-gtb|Ferrari|296 GTB (V6)|2021|s|v6-120|88 82 9.4 8500|663@8000|740@6250|1470 330|place=mid air=turbo boost=1.6|idle=950 gears=8
ferrari-roma|Ferrari|Roma|2020|s|v8f|86.5 82 9.4 7500|620@7000|760@3000-5750|1570 320|air=turbo boost=1.1|idle=850 gears=8
ferrari-599-gtb|Ferrari|599 GTB Fiorano|2006|s|v12-65|92 75.2 11.2 8400|620@7600|608@5600|1690 330||idle=950 vvt=25
ferrari-f12-berlinetta|Ferrari|F12berlinetta|2012|s|v12-65|94 75.2 13.5 8700|740@8250|690@6000|1630 340||idle=950 vvt=25 gears=7
ferrari-purosangue|Ferrari|Purosangue|2022|s|v12-65|94 78 13.6 8250|725@7750|716@6250|2180 310|drive=awd|idle=800 vvt=25 gears=8
ferrari-12cilindri|Ferrari|12Cilindri|2024|s|v12-65|94 78 13.5 9500|830@9250|678@7250|1560 340||idle=950 vvt=25 gears=8
ferrari-f50|Ferrari|F50|1995|s|v12-65|85 69 11.3 8700|520@8500|471@6500|1230 325|front=0.42|idle=1100 itb=1
ferrari-288-gto|Ferrari|288 GTO|1984|c|v8f|80 71 7.6 7750|400@7000|496@3800|1160 305|place=mid air=turbo boost=0.8|idle=1000 cat=0 gears=5
ferrari-dino-246|Ferrari|Dino 246 GT|1969|c|v6|92.5 60 9 7800|195@7600|226@5500|1080 245|place=mid heads=2|idle=950 cat=0 gears=5
ferrari-308-gtb|Ferrari|308 GTB|1975|c|v8f|81 71 8.8 7700|255@7600|284@5000|1250 250|place=mid heads=2|idle=1000 cat=0 gears=5
ferrari-daytona|Ferrari|365 GTB/4 Daytona|1968|c|v12|81 71 9.3 7700|352@7500|431@5500|1450 280|heads=2|idle=950 cat=0 gears=5
ferrari-312-t|Ferrari|312 T (Formula 1)|1975|r|f12|80 49.6 11.5 12500|500@12200|325@10000|598 300|place=mid exhaust=open down=1.6|idle=2200 itb=1 cat=0 gears=5
ferrari-330-p4|Ferrari|330 P4|1967|r|v12|77 71 10.5 8200|450@8000|420@6000|850 320|place=mid exhaust=open heads=2 down=0.4|idle=1300 itb=1 cat=0 gears=5
ferrari-monza-sp2|Ferrari|Monza SP2|2019|s|v12-65|94 78 13.6 8900|810@8500|719@7000|1520 300|box=dct front=0.47|idle=950 vvt=25 gears=7
ferrari-812-competizione|Ferrari|812 Competizione|2021|s|v12-65|94 78 13.5 9500|830@9250|692@7000|1487 340|box=dct front=0.49 down=0.6|idle=950 vvt=25 gears=7
ferrari-daytona-sp3|Ferrari|Daytona SP3|2022|s|v12-65|94 78 13.6 9500|840@9250|697@7250|1485 340|box=dct front=0.44 down=0.6|idle=950 vvt=25 gears=7
ferrari-sf90-stradale|Ferrari|SF90 Stradale (V8)|2019|s|v8f|88 82 9.5 8000|780@7500|800@6000|1570 340|place=mid drive=awd air=turbo boost=1.5 box=dct down=0.8|idle=950 gears=8
ferrari-f80|Ferrari|F80 (V6)|2025|s|v6-120|88 82 9.5 9200|900@8750|850@5550|1525 350|place=mid drive=awd air=turbo boost=2.2 box=dct down=2|idle=1000 gears=8
ferrari-488-pista|Ferrari|488 Pista|2018|s|v8f|86.5 83 9.6 8000|720@8000|770@3000|1385 340|place=mid air=turbo boost=1.3 box=dct down=0.6|idle=950 gears=7
ferrari-458-speciale|Ferrari|458 Speciale|2013|s|v8f|94 81 14 9000|605@9000|540@6000|1395 325|place=mid box=dct down=0.6|idle=1000 vvt=25 gears=7
ferrari-430-scuderia|Ferrari|430 Scuderia|2007|s|v8f|92 81 11.9 8700|510@8500|470@5250|1350 320|place=mid box=amt|idle=1000 vvt=25
ferrari-360-challenge-stradale|Ferrari|360 Challenge Stradale|2003|s|v8f|85 79 11.2 8600|425@8500|373@4750|1280 300|place=mid box=amt|idle=1000 vvt=25
ferrari-ff|Ferrari|FF|2011|s|v12-65|94 75.2 12.3 8200|660@8000|683@6000|1880 335|drive=awd box=dct|idle=850 vvt=25 gears=7
ferrari-california-t|Ferrari|California T|2014|s|v8f|86.5 82 9.45 7500|560@7500|755@4750|1730 316|air=turbo boost=1.2 box=dct|idle=850 gears=7
ferrari-550-maranello|Ferrari|550 Maranello|1996|s|v12-65|88 75 10.8 7700|485@7000|568@5000|1690 320||idle=900
ferrari-575m-maranello|Ferrari|575M Maranello|2002|s|v12-65|89 77 11 7750|515@7250|588@5250|1730 325|box=amt|idle=900
ferrari-456-gt|Ferrari|456 GT|1992|c|v12-65|88 75 10.6 7000|442@6250|550@4500|1690 302||idle=850
ferrari-348-tb|Ferrari|348 tb|1989|c|v8f|85 75 10.4 7500|300@7200|317@4200|1393 275|place=mid style=0.6|idle=950 gears=5
ferrari-328-gtb|Ferrari|328 GTB|1985|c|v8f|83 73.6 9.8 7700|270@7000|304@5500|1263 263|place=mid|idle=1000 cat=0 gears=5
ferrari-512-tr|Ferrari|512 TR|1991|c|f12|82 78 10 7500|428@6750|491@5500|1473 314|front=0.41|idle=950 gears=5
ferrari-512-bb|Ferrari|512 BB|1976|c|f12|82 78 9.2 7000|360@6200|451@4600|1400 283|front=0.42 heads=2|idle=950 cat=0 gears=5
ferrari-275-gtb-4|Ferrari|275 GTB/4|1966|c|v12|77 58.8 9.2 8200|300@8000|294@6000|1100 268|heads=2|idle=950 cat=0 gears=5
ferrari-412-t2|Ferrari|412 T2 (Formula 1)|1995|r|v12-75|86 43 12.5 17200|690@17000|302@14000|595 330|place=mid exhaust=open down=3.6 box=seq|idle=3500 itb=1 cat=0
ferrari-333-sp|Ferrari|333 SP|1994|r|v12-65|85 58.7 12.5 11500|650@11000|440@9000|940 310|place=mid exhaust=open down=3 box=seq|idle=1800 itb=1 cat=0 gears=5
ferrari-fxx-k|Ferrari|FXX-K (V12)|2014|r|v12-65|94 75.2 13.5 9500|860@9200|750@6500|1350 345|front=0.41 exhaust=open down=2.5 box=dct|idle=1100 vvt=25 gears=7
lamborghini-aventador-svj|Lamborghini|Aventador SVJ|2018|s|v12|95 76.4 11.8 8700|770@8500|720@6750|1525 350|drive=awd front=0.43 down=1.0|idle=950 vvt=25 gears=7
lamborghini-huracan-evo|Lamborghini|Huracán EVO|2019|s|v10-90|84.5 92.8 12.7 8700|640@8000|600@6500|1422 325|drive=awd front=0.42|idle=950 vvt=25 gears=7
lamborghini-countach-qv|Lamborghini|Countach LP500 QV|1985|c|v12|85.5 75 9.5 7500|455@7000|500@5200|1490 298|front=0.42|idle=1000 itb=1 cat=0 gears=5
lamborghini-miura-sv|Lamborghini|Miura P400 SV|1971|c|v12|82 62 10.7 8000|385@7850|388@5750|1245 290|front=0.42 heads=2|idle=1000 itb=1 cat=0 gears=5
lamborghini-diablo|Lamborghini|Diablo|1990|s|v12|87 80 10 7500|492@7000|580@5200|1576 325|front=0.42|idle=900 gears=5
lamborghini-murcielago-lp640|Lamborghini|Murciélago LP640|2006|s|v12|88 89 11 8500|640@8000|660@6000|1665 340|front=0.42 drive=awd|idle=900 vvt=20
lamborghini-gallardo-lp560|Lamborghini|Gallardo LP560-4|2008|s|v10-90|84.5 92.8 12.5 8500|560@8000|540@6500|1410 325|front=0.42 drive=awd|idle=900 vvt=20
lamborghini-urus|Lamborghini|Urus|2018|p|v8|86 86 9.7 6800|650@6000|850@2250-4500|2200 305|drive=awd air=turbo boost=1.3|idle=700 gears=8 cda=0.9
lamborghini-revuelto|Lamborghini|Revuelto (V12)|2023|s|v12|95 76.4 12.6 9500|825@9250|725@6750|1772 350|front=0.42 drive=awd|idle=950 vvt=25 gears=8
lamborghini-temerario|Lamborghini|Temerario (V8)|2024|s|v8f|90 78.5 9.3 10000|800@9300|730@4000-7000|1690 343|place=mid drive=awd air=turbo boost=1.4|idle=950 gears=8
lamborghini-huracan-sto|Lamborghini|Huracán STO|2021|s|v10-90|84.5 92.8 12.7 8700|640@8000|565@6500|1339 310|place=mid front=0.41 box=dct down=1.2|idle=950 vvt=25 gears=7
lamborghini-gallardo|Lamborghini|Gallardo 5.0|2003|s|v10-90e|82.5 92.8 11 8100|500@7800|510@4500|1430 309|drive=awd front=0.42|idle=900 vvt=20
lamborghini-murcielago|Lamborghini|Murciélago 6.2|2001|s|v12|87 86.8 10.7 7700|580@7500|650@5400|1650 330|drive=awd front=0.42|idle=900 vvt=20
lamborghini-aventador-lp700|Lamborghini|Aventador LP 700-4|2011|s|v12|95 76.4 11.8 8350|700@8250|690@5500|1575 350|drive=awd front=0.43 box=amt|idle=950 vvt=25 gears=7
lamborghini-countach-lp400|Lamborghini|Countach LP400|1974|c|v12|82 62 10.5 8200|375@8000|361@5000|1065 288|front=0.42 heads=2|idle=950 cat=0 gears=5
lamborghini-jalpa|Lamborghini|Jalpa 3.5|1981|c|v8f|86 75 9.2 7500|255@7000|314@3500|1510 248|place=mid heads=2|idle=950 cat=0 gears=5
lamborghini-lm002|Lamborghini|LM002|1986|c|v12|85.5 75 9.5 7000|450@6800|500@4500|2700 210|drive=awd|idle=850 cat=0 gears=5 cda=1.6
porsche-911-gt3-rs|Porsche|911 GT3 RS (992)|2022|s|b6|102 81.5 13.3 9000|525@8500|465@6300|1450 296|place=rear down=2.2|idle=950 itb=1 vvt=20 cross=2 gears=7
porsche-911-turbo-s|Porsche|911 Turbo S (992)|2020|s|b6|102 76.4 8.7 7200|650@6750|800@2500-4000|1640 330|drive=awd place=rear air=turbo boost=1.4|idle=800 pipeGap=0.9 gears=8
porsche-carrera-gt|Porsche|Carrera GT|2003|s|v10-68|98 76 12 8400|612@8000|590@5750|1380 330|front=0.42|idle=950 vvt=20
porsche-911-carrera-rs|Porsche|911 Carrera RS 2.7|1973|c|b6|90 70.4 8.5 7200|210@6300|255@5100|975 245|place=rear heads=2|idle=900 itb=1 cat=0 cross=2 gears=5
porsche-911-carrera-s|Porsche|911 Carrera S (992)|2019|p|b6|91 76.4 10.5 7500|450@6500|530@2300-5000|1515 308|place=rear air=turbo boost=0.9|idle=750 pipeGap=0.5 gears=8
porsche-911-gt3-997|Porsche|911 GT3 (997)|2009|s|b6|102.7 76.4 12.2 8500|435@7600|430@6250|1395 312|place=rear down=0.5|idle=900 cross=2 vvt=20
porsche-911-turbo-930|Porsche|911 Turbo 3.3 (930)|1978|c|b6|97 74.4 7 6800|300@5500|412@4000|1300 260|place=rear heads=2 air=turbo boost=0.8|idle=950 cat=0 gears=4
porsche-911-993|Porsche|911 Carrera (993)|1993|c|b6|100 76.4 11.3 6800|272@6100|330@5000|1370 270|place=rear heads=2|idle=850 cross=1
porsche-959|Porsche|959|1987|c|b6|95 67 8.3 7300|450@6500|500@5000|1450 317|place=rear drive=awd air=turbo boost=0.9|idle=950
porsche-918-spyder|Porsche|918 Spyder (V8)|2013|s|v8f|95 81 13.5 9150|608@8700|530@6700|1674 345|place=mid drive=awd down=0.8|idle=950 vvt=20 gears=7
porsche-718-cayman-gt4|Porsche|718 Cayman GT4|2019|p|b6|102 81.5 13 8000|420@7600|420@5000-6800|1420 304|place=mid down=0.5|idle=850 cross=2 vvt=20
porsche-718-cayman|Porsche|718 Cayman|2016|p|b4|91 76.4 9.5 7500|300@6500|380@1950-4500|1335 275|place=mid air=turbo boost=1|idle=800 gears=7
porsche-cayenne-turbo|Porsche|Cayenne Turbo|2018|p|v8|86 86 10.1 6800|550@5900|770@2000-4500|2175 286|drive=awd air=turbo boost=1.1|idle=650 gears=8 cda=0.95
porsche-944-turbo|Porsche|944 Turbo|1985|c|i4|100 78.9 8 6500|220@5800|330@3500|1280 245|heads=2 air=turbo boost=0.75|idle=850 gears=5
porsche-917k|Porsche|917 K|1970|r|f12|85 66 10.5 8700|580@8400|500@6800|800 340|place=mid exhaust=open heads=2 down=0.7|idle=1500 itb=1 cat=0 gears=5
porsche-962-c|Porsche|962 C (Le Mans)|1985|r|b6|95 70.4 9 8500|680@8200|660@5000|850 350|place=mid air=turbo boost=1.2 exhaust=open down=3.6|idle=1300 cat=0 gears=5
porsche-911-gt2-rs|Porsche|911 GT2 RS (991)|2017|s|b6|102 77.5 9 7200|700@7000|750@2500-4500|1470 340|place=rear air=turbo boost=1.55 box=dct down=1|idle=850 gears=7
porsche-911-gt1|Porsche|911 GT1 Straßenversion|1996|s|b6|95 74.4 9 7200|544@7000|600@4250|1150 310|place=mid air=turbo boost=1.05 down=1|idle=950
porsche-911-turbo-993|Porsche|911 Turbo (993)|1995|s|b6|100 76.4 8 6800|408@5750|540@4500|1500 290|place=rear drive=awd air=turbo boost=0.8 heads=2|idle=850
porsche-911-carrera-996|Porsche|911 Carrera (996)|1997|p|b6|96 78 11.3 7300|300@6800|350@4600|1320 280|place=rear|idle=750 vvt=20
porsche-928-gts|Porsche|928 GTS|1992|c|v8|100 85.9 10.4 6600|350@5700|500@4250|1620 275||idle=700 gears=5
porsche-968-cs|Porsche|968 Club Sport|1993|c|i4|104 88 11 6900|240@6200|305@4100|1320 252||idle=840
porsche-924|Porsche|924|1976|c|i4|86.5 84.4 9.3 6500|125@5800|165@3500|1080 200|heads=2 style=0.3|idle=900 cat=0 gears=4
porsche-914-6|Porsche|914/6|1970|c|b6|80 66 8.6 6800|110@5800|157@4200|940 201|place=mid heads=2|idle=950 cat=0 gears=5
porsche-356-b|Porsche|356 B 1600 S|1960|c|b4|82.5 74 9 5700|75@5000|117@3700|935 175|place=rear heads=2|idle=850 cat=0 gears=4 thrDia=22.3 ca50=9 headFlow=1.023 friction=1.654 inDur=240 exDur=240 runLen=420 lamFull=0.8
porsche-550-spyder|Porsche|550 Spyder|1953|c|b4|85 66 9.5 7500|110@6500|121@5300|590 220|place=mid heads=2|idle=1100 cat=0 gears=4
porsche-917-30|Porsche|917/30 (Can-Am)|1973|r|f12|90 70.4 6.5 8400|1100@7800|1098@6400|820 385|place=mid air=turbo boost=1.3 exhaust=open heads=2 down=2|idle=1500 cat=0 gears=4 bov=0
porsche-boxster-986|Porsche|Boxster 2.5 (986)|1996|p|b6|85.5 72 11 6700|204@6000|245@4500|1250 240|place=mid|idle=750 gears=5
porsche-718-cayman-gt4-rs|Porsche|718 Cayman GT4 RS|2022|s|b6|102 81.5 13.3 9000|500@8400|450@6750|1415 315|place=mid box=dct down=0.8|idle=950 itb=1 vvt=25 gears=7
porsche-macan-turbo|Porsche|Macan Turbo|2014|p|v6-90|96 83 10.5 6700|400@6000|550@1350-4500|1925 266|drive=awd air=turbo boost=1.2 box=dct|idle=650 gears=7 cda=0.95
porsche-panamera-turbo|Porsche|Panamera Turbo|2016|p|v8|86 86 10.1 6800|550@5750|770@1960-4500|1995 306|drive=awd air=turbo boost=1.3 box=dct|idle=600 gears=8
porsche-911-rsr|Porsche|911 RSR (991)|2017|r|b6|102 81.5 13 9400|510@8000|480@6500|1320 305|place=mid exhaust=open down=3 box=seq|idle=1500 itb=1 cat=0
porsche-911-964|Porsche|911 Carrera 2 (964)|1989|c|b6|100 76.4 11.3 6800|250@6100|310@4800|1350 260|place=rear heads=2|idle=820 gears=5
mclaren-720s|McLaren|720S|2017|s|v8f|93 73.5 8.7 8500|720@7500|770@5500-6500|1419 341|place=mid air=turbo boost=1.4 down=0.6|idle=900 gears=7
mclaren-f1|McLaren|F1|1993|s|v12|86 87 11 7500|627@7400|650@5600|1138 386|front=0.42|idle=850 itb=1
mclaren-p1|McLaren|P1 (V8)|2013|s|v8f|93 69.9 8.7 8300|737@7500|720@4000|1490 350|place=mid air=turbo boost=1.6 down=1.9|idle=950 gears=7
mclaren-570s|McLaren|570S|2015|s|v8f|93 69.9 8.7 8200|570@7500|600@5000-6500|1440 328|place=mid air=turbo boost=1.1|idle=900 gears=7
mclaren-senna|McLaren|Senna|2018|s|v8f|93 73.5 8.7 8500|800@7250|800@5500-6700|1309 340|place=mid air=turbo boost=1.4 exhaust=open down=2.7|idle=950 gears=7
mclaren-artura|McLaren|Artura (V6)|2022|s|v6-120|84 90 9.8 8500|585@7500|585@2250-7000|1498 330|place=mid air=turbo boost=1.4|idle=900 gears=8
mclaren-mp4-4|McLaren|MP4/4 (Formula 1)|1988|r|v6-80|79 50.8 9.4 13000|685@12300|424@10000|540 335|place=mid air=turbo boost=1.5 exhaust=open down=3.2|idle=3000 itb=1 cat=0 limiter=2 limHz=12
mclaren-765lt|McLaren|765LT|2020|s|v8f|93 73.5 8.7 8500|765@7500|800@5500|1339 330|place=mid air=turbo boost=1.4 box=dct down=0.8|idle=950 gears=7
bugatti-chiron|Bugatti|Chiron|2016|s|w16|86 86 8.3 6800|1500@6700|1600@2000-6000|1995 420|drive=awd front=0.43 air=turbo boost=1.6|idle=750 gears=7
bugatti-veyron|Bugatti|Veyron 16.4|2005|s|w16|86 86 9 6500|1001@6000|1250@2200-5500|1888 407|front=0.42 drive=awd air=turbo boost=1.1|idle=800 gears=7
bugatti-eb110-ss|Bugatti|EB110 SS|1992|s|v12|81 56.6 8 8400|611@8250|650@4200|1418 351|drive=awd front=0.4 air=turbo boost=1.2|idle=950
bugatti-tourbillon|Bugatti|Tourbillon (V16)|2026|s|v16|92 78.5 14.5 9000|1000@9000|900@7000|1995 445|drive=awd front=0.45 box=dct|idle=900 vvt=25 gears=8
bugatti-type-35-b|Bugatti|Type 35 B|1927|c|i8|60 100 6.5 5800|138@5500|200@3500|750 205|air=super boost=0.5 heads=2 exhaust=open down=0|idle=900 cat=0 gears=4 scKind=0
pagani-huayra|Pagani|Huayra|2012|s|v12|82.6 93 9 6500|730@5800|1000@2250-4500|1350 370|front=0.44 air=turbo boost=1 down=0.7|idle=750 nEx=1 dEx=38 gears=7
pagani-zonda-s|Pagani|Zonda S 7.3|2002|s|v12|91.5 92.4 10 6800|555@5900|750@4050|1250 335|front=0.42|idle=850
pagani-utopia|Pagani|Utopia|2022|s|v12|82.6 93 9 6700|864@6000|1100@2800-5900|1280 350|front=0.42 air=turbo boost=1.1|idle=750 gears=7
pagani-zonda-r|Pagani|Zonda R|2009|r|v12|89 80.2 12 8000|750@7500|710@5700|1070 350|front=0.42 exhaust=open down=2.5 box=seq|idle=1200 itb=1 cat=0
maserati-mc20|Maserati|MC20|2020|s|v6-90u|88 82 11 8000|630@7500|730@3000-5500|1475 325|place=mid air=turbo boost=1.6|idle=900 gears=8
maserati-granturismo-s|Maserati|GranTurismo S|2008|s|v8|94 84.5 11.25 7500|440@7000|490@4750|1880 295||idle=750 vvt=20
maserati-ghibli-s|Maserati|Ghibli S|2013|p|v6|86.5 84.5 9.7 6500|410@5500|550@1750-5000|1810 284|air=turbo boost=1.1|idle=700 gears=8
maserati-bora|Maserati|Bora 4.7|1971|c|v8|93.9 85 8.5 6200|310@6000|460@4200|1400 280|place=mid heads=2|idle=850 cat=0 gears=5
maserati-mc12|Maserati|MC12|2004|s|v12-65|92 75.2 11.2 7700|630@7500|652@5500|1335 330|front=0.41 box=amt down=1.2|idle=950 vvt=25
maserati-quattroporte|Maserati|Quattroporte 4.2|2004|p|v8|92 79.8 11 7600|400@7000|451@4500|1930 275|box=auto|idle=750 vvt=20
maserati-3200-gt|Maserati|3200 GT|1998|p|v8|80 80 8 6700|370@6250|491@2700|1590 280|air=turbo boost=0.8|idle=850
maserati-biturbo|Maserati|Biturbo|1981|c|v6-90|82 63 7.8 6500|180@6000|253@3500|1086 215|air=turbo boost=0.75 heads=2|idle=900 cat=0 gears=5 bov=0
maserati-levante-trofeo|Maserati|Levante Trofeo|2018|p|v8|86.5 80.8 9.5 7000|580@6250|730@2500-5000|2170 304|drive=awd air=turbo boost=1.2 box=auto|idle=650 gears=8 cda=1
aston-martin-db9|Aston Martin|DB9|2004|p|v12|89 79.5 10.3 7000|456@6000|570@5000|1760 300||idle=800
aston-martin-vantage|Aston Martin|Vantage|2018|s|v8|83 92 10.5 7000|510@6000|685@2000-5000|1630 314|air=turbo boost=1.2|idle=700 gears=8
aston-martin-db5|Aston Martin|DB5|1963|c|i6|96 92 8.9 6000|286@5500|390@3850|1465 233|heads=2|idle=750 cat=0 gears=5
aston-martin-valkyrie|Aston Martin|Valkyrie|2021|s|v12-65|96 74.8 14 11100|1015@10500|740@7000|1270 355|front=0.41 box=amt down=4.5|idle=1100 itb=1 vvt=25 gears=7
aston-martin-dbs-superleggera|Aston Martin|DBS Superleggera|2018|s|v12|89 69.7 9.3 7000|725@6500|900@1800-5000|1770 340|air=turbo boost=1 box=auto|idle=650 gears=8
aston-martin-one-77|Aston Martin|One-77|2009|s|v12|94 87.8 10.9 7600|760@7500|750@5000|1630 354|box=amt|idle=850
aston-martin-v8-vantage-1977|Aston Martin|V8 Vantage (1977)|1977|c|v8|100 85 9.5 6300|380@6000|515@4000|1820 274|heads=2|idle=850 cat=0 gears=5
aston-martin-v8-vantage-2005|Aston Martin|V8 Vantage 4.3|2005|p|v8|89 86 11.3 7500|385@7000|410@5000|1570 280||idle=750 vvt=20
aston-martin-vulcan|Aston Martin|Vulcan|2015|r|v12|94 84 12 8000|831@7750|780@6500|1350 320|exhaust=open down=2.5 box=seq|idle=1100 itb=1 cat=0
lexus-lfa|Lexus|LFA|2010|s|v10|88 79 12 9000|560@8700|480@7000|1480 325||idle=950 itb=1 vvt=25
lexus-is-f|Lexus|IS F|2007|p|v8|94 89.5 11.8 6900|423@6600|505@5200|1714 270||idle=650 vvt=25 gears=8
lexus-lc-500|Lexus|LC 500|2017|p|v8|94 89.5 12.3 7300|477@7100|540@4800|1935 270||idle=650 vvt=25 gears=8
lexus-ls-400|Lexus|LS 400|1989|d|v8|87.5 82.5 10 6000|245@5400|353@4400|1750 250|box=auto|idle=600 gears=4
ford-gt40|Ford|GT40 Mk II|1966|c|v8|107.5 96 10.5 6800|492@6200|644@3200|1200 330|place=mid heads=2|idle=950 cat=0 gears=5
ford-fiesta-1-0-ecoboost|Ford|Fiesta 1.0 EcoBoost 100|2017|d|i3|71.9 82 10 6300|100@4500|170@1500-4000|1144 183|drive=fwd air=turbo boost=0.9|idle=850
ford-fiesta-st|Ford|Fiesta ST|2018|p|i3|84 90 9.7 6500|200@6000|290@1600-4000|1187 232|drive=fwd air=turbo boost=1.4|idle=850
ford-focus-rs-mk2|Ford|Focus RS (Mk2)|2009|p|i5|83 93.2 8.5 7000|305@6500|440@2300-4500|1467 263|drive=fwd air=turbo boost=1.4|idle=800
ford-mustang-gt|Ford|Mustang GT 5.0|2018|p|v8|93 92.7 12 7400|466@7000|569@4600|1756 250||idle=700 vvt=30
ford-shelby-gt350|Ford|Mustang Shelby GT350|2015|p|v8f|94 93 12 8250|533@7500|582@4750|1705 290||idle=850 vvt=30
ford-focus-rs-mk3|Ford|Focus RS (Mk3)|2016|p|i4|87.5 94 9.4 6800|350@6000|440@2000-4500|1524 266|drive=awd air=turbo boost=1.4|idle=800
ford-escort-rs-cosworth|Ford|Escort RS Cosworth|1992|c|i4|90.8 77 8 7000|227@6250|304@3500|1275 232|drive=awd air=turbo boost=0.8|idle=900 gears=5
ford-sierra-rs-cosworth|Ford|Sierra RS Cosworth|1986|c|i4|90.8 77 8 7000|204@6000|276@4500|1205 240|air=turbo boost=0.6|idle=900 cat=0 gears=5 bov=0
ford-gt-2005|Ford|GT (2005)|2004|s|v8|90.2 105.8 8.4 6500|558@6300|678@4500|1520 330|place=mid air=super boost=0.8|idle=800 scKind=2
ford-gt-2017|Ford|GT (2017)|2017|s|v6|92.5 86.7 10 7000|656@6250|746@5900|1385 347|place=mid air=turbo boost=1.4 down=0.9|idle=850 gears=7
ford-f-150-raptor|Ford|F-150 Raptor|2017|p|v6|92.5 86.7 10.5 6200|450@5000|691@3500|2500 172|drive=awd air=turbo boost=1.2|idle=650 gears=8 cda=1.4
ford-escort-rs2000|Ford|Escort RS2000 (Mk2)|1976|c|i4|90.8 76.95 9.2 6500|110@5500|162@3750|935 176|heads=2 style=0.25|idle=900 cat=0 gears=4
ford-capri-2-8-injection|Ford|Capri 2.8 Injection|1981|c|v6|93 68.5 9.2 6000|160@5700|221@4300|1230 210|heads=2|idle=850 cat=0 gears=5
ford-rs200|Ford|RS200|1984|c|i4|86 77.6 8.2 7600|250@6500|292@4000|1180 225|place=mid drive=awd air=turbo boost=0.8|idle=950 cat=0 gears=5 bov=0
ford-puma-1997|Ford|Puma 1.7 (1997)|1997|p|i4|80 83.5 10.3 6900|125@6300|157@4500|1035 203|drive=fwd|idle=800 vvt=20 gears=5
ford-ka|Ford|Ka 1.3|1996|d|i4|74 75.5 9.5 5700|60@5000|105@2500|871 155|drive=fwd heads=2|idle=850 gears=5
ford-focus-1-6|Ford|Focus 1.6 (Mk1)|1998|d|i4|79 81.4 11 6500|101@6000|145@4000|1080 185|drive=fwd|idle=780 gears=5
ford-focus-1-5-tdci|Ford|Focus 1.5 TDCi|2015|d|i4|73.5 88.3 16 4900|120@3600|270@1750|1380 193|drive=fwd fuel=diesel air=turbo boost=1.4 heads=2|idle=780
ford-fiesta-st150|Ford|Fiesta ST150|2004|p|i4|87.5 83.1 10 6900|150@6000|190@4500|1137 208|drive=fwd|idle=800 gears=5
ford-focus-st-mk2|Ford|Focus ST 225 (Mk2)|2005|p|i5|83 93.2 9 6600|226@6000|320@1600-4000|1392 241|drive=fwd air=turbo boost=0.7|idle=750
ford-mondeo-st220|Ford|Mondeo ST220|2002|p|v6|89 79.5 10 6900|226@6150|280@4900|1510 243|drive=fwd|idle=700
ford-transit-2-0|Ford|Transit 2.0 EcoBlue|2016|d|i4|84 90 16.5 4700|130@3500|385@1500-2000|1950 160|fuel=diesel air=turbo boost=1.6|idle=780 cda=1.45
ford-mustang-1965|Ford|Mustang 289 Hi-Po (1965)|1965|c|v8|101.6 72.9 10.5 6500|275@6000|423@3400|1330 200|heads=2|idle=850 cat=0 gears=4
ford-mustang-gt-390|Ford|Mustang GT 390 (1968)|1968|c|v8|102.9 96 10.5 5600|330@4800|579@3200|1560 190|heads=2|idle=750 cat=0 gears=4
ford-mustang-boss-429|Ford|Mustang Boss 429|1969|c|v8|110.7 91.2 10.5 6200|380@5200|610@3400|1700 195|heads=2|idle=850 cat=0 gears=4
ford-mustang-5-0-foxbody|Ford|Mustang 5.0 LX (1987)|1987|c|v8|101.6 76.2 9.2 5500|228@4200|407@3000|1430 225|heads=2|idle=700 gears=5
ford-mustang-gt500|Ford|Mustang Shelby GT500|2020|p|v8|94 93 9.5 7500|770@7300|847@5000|1894 290|air=super boost=0.83 box=dct|idle=700 gears=7
ford-crown-victoria|Ford|Crown Victoria Police Interceptor|2006|d|v8|90.2 90 9.4 5600|253@5000|403@4000|1880 210|heads=2 box=auto|idle=650 gears=4 cda=0.85
ford-falcon-xb-gt|Ford|Falcon XB GT 351|1973|c|v8|101.6 88.9 10 5800|304@5400|515@3400|1550 220|heads=2|idle=800 cat=0 gears=4
ford-model-t|Ford|Model T|1908|c|i4|95.25 101.6 4 2000|20@1600|113@900|600 68|heads=2 exhaust=quiet|idle=450 cat=0 gears=4 cda=1.2 ca50=14 thrDia=13.3 headFlow=0.5 friction=1.568 inDur=246 exDur=246 runLen=420 lamFull=0.8
mercedes-amg-gt-r|Mercedes-AMG|GT R|2016|s|v8|83 92 10.5 7000|585@6250|700@2100-5500|1575 318|air=turbo boost=1.3|idle=700 gears=7
mercedes-amg-a-45-s|Mercedes-AMG|A 45 S|2019|p|i4|83 92 9 7200|421@6750|500@5000-5250|1550 270|drive=awd air=turbo boost=2|idle=800 gears=8
mercedes-g-63|Mercedes-AMG|G 63|2018|p|v8|83 92 8.6 7000|585@6000|850@2500-3500|2485 220|drive=awd air=turbo boost=1.3|idle=650 gears=8 cda=1.2
mercedes-c-63-s|Mercedes-AMG|C 63 S (W205)|2014|p|v8|83 92 10.5 7000|510@6000|700@1750-4500|1655 290|air=turbo boost=1.2 box=auto|idle=650 gears=7
mercedes-amg-gt-black-series|Mercedes-AMG|GT Black Series|2020|s|v8f|83 92 8.6 7200|730@6800|800@2000-6000|1540 325|air=turbo boost=1.7 box=dct down=1.6|idle=850 gears=7 cross=0 pipeGap=1.5
mercedes-f1-w11|Mercedes-AMG|W11 (Formula 1, V6 only)|2020|r|v6-90|80 53 16 12500|850@11500|540@9500|746 330|place=mid air=turbo boost=2.8 exhaust=open down=6 box=seq|idle=3500 itb=1 cat=0 gears=8
mercedes-amg-gt3|Mercedes-AMG|GT3|2016|r|v8|102.2 94.6 11.5 7600|550@7000|650@5250|1285 290|exhaust=open down=3 box=seq|idle=1100 cat=0
mercedes-sls-amg|Mercedes-Benz|SLS AMG|2010|s|v8|102.2 94.6 11.3 7200|571@6800|650@4750|1620 317||idle=750 vvt=25 gears=7
mercedes-a-200|Mercedes-Benz|A 200|2018|d|i4|72.2 81.4 10.6 6500|163@5500|250@1620-4000|1375 225|drive=fwd air=turbo boost=1|idle=750 gears=7
mercedes-c-220-d|Mercedes-Benz|C 220 d|2018|d|i4|82 92.3 15.5 4800|194@3800|400@1600-2800|1625 240|air=turbo boost=1.8 fuel=diesel|idle=720 gears=8
mercedes-c-63-amg|Mercedes-Benz|C 63 AMG (W204)|2008|p|v8|102.2 94.6 11.3 7200|457@6800|600@5000|1655 250||idle=650 vvt=25 gears=7
mercedes-300-sl|Mercedes-Benz|300 SL|1954|c|i6|85 88 8.55 6400|215@5800|275@4600|1295 235|heads=2|idle=800 cat=0 gears=4
mercedes-190-e-evo-2|Mercedes-Benz|190 E 2.5-16 Evo II|1990|c|i4|97.3 82.8 10.5 7700|235@7200|245@5500|1340 250||idle=950 gears=5 vvt=0
mercedes-slr-mclaren|Mercedes-Benz|SLR McLaren|2003|s|v8|97 92 8.8 7000|626@6500|780@3250-5000|1768 334|air=super boost=0.9|idle=750 nEx=1 dEx=42 gears=5 scKind=2
mercedes-s-65-amg|Mercedes-Benz|S 65 AMG|2013|p|v12|82.6 93 9 6000|630@5100|1000@2300-4300|2250 250|air=turbo boost=1|idle=600 nEx=1 dEx=38 gears=7
mercedes-e-55-amg|Mercedes-Benz|E 55 AMG (W211)|2003|p|v8|97 92 9 6300|476@6100|700@2650-4500|1835 250|air=super boost=0.8 heads=2 box=auto|idle=600 gears=5 scKind=2
mercedes-clk-gtr|Mercedes-Benz|CLK GTR|1998|s|v12|89 92.4 10.5 7200|612@6800|731@5250|1440 320|front=0.42 box=amt down=1.2|idle=900
mercedes-500-e|Mercedes-Benz|500 E|1990|c|v8|96.5 85 10 6200|326@5700|480@3900|1700 250|box=auto|idle=650 vvt=20 gears=4
mercedes-300-sel-6-3|Mercedes-Benz|300 SEL 6.3|1968|c|v8|103 95 9 5200|250@4000|500@2800|1780 220|box=auto heads=2|idle=600 cat=0 gears=4 ca50=15 thrDia=54.5 headFlow=0.8 friction=2.263 inDur=235 exDur=235 runLen=420 lamFull=0.8
mercedes-280-sl|Mercedes-Benz|280 SL "Pagoda"|1967|c|i6|86.5 78.8 9.5 6500|170@5750|240@4500|1360 200|heads=2|idle=800 cat=0 gears=4
mercedes-sl-600|Mercedes-Benz|SL 600 (R129)|1992|c|v12|89 80.2 10 6000|394@5200|570@3800|1980 250|box=auto|idle=600 vvt=20 gears=4
mercedes-slk-230|Mercedes-Benz|SLK 230 Kompressor|1996|p|i4|90.9 88.4 8.8 6100|193@5300|280@2500-4800|1325 231|air=super boost=0.4|idle=780 gears=5 scKind=0
mercedes-a-160|Mercedes-Benz|A 160 (W168)|1997|d|i4|80 79.5 10.8 6000|102@5250|150@4000|1060 182|drive=fwd heads=2|idle=750 gears=5
mercedes-e-320-cdi|Mercedes-Benz|E 320 CDI (W211)|2003|d|i6|88 88.4 18 4800|204@4200|500@1800-2600|1735 243|fuel=diesel air=turbo boost=1.3 box=auto|idle=650 gears=5
mercedes-g-400-d|Mercedes-Benz|G 400 d|2019|d|i6|82 92.3 15.5 4800|330@3800|700@1200-3200|2460 210|drive=awd fuel=diesel air=turbo boost=1.8 box=auto|idle=620 gears=8 cda=1.45
mercedes-240-d|Mercedes-Benz|240 D (W123)|1976|c|i4|90.9 92.4 21 5000|72@4400|137@2400|1390 143|fuel=diesel heads=2 exhaust=quiet|idle=750 gears=4 lamFull=1.45
mercedes-w196|Mercedes-Benz|W 196 (Formula 1)|1954|r|i8|76 68.8 12 9000|257@8250|247@6300|720 280|exhaust=open heads=2 down=0|idle=1600 itb=1 cat=0 gears=5
bmw-m3-e46|BMW|M3 (E46)|2000|p|i6|87 91 11.5 8000|343@7900|365@4900|1570 250||idle=850 itb=1 vvt=25 limiter=2 limHz=9
bmw-m3-e92|BMW|M3 (E92)|2007|p|v8|92 75.2 12 8400|420@8300|400@3900|1655 250||idle=800 itb=1 vvt=25 gears=7
bmw-m5-e60|BMW|M5 (E60)|2005|p|v10-90|92 75.2 12 8250|507@7750|520@6100|1830 250||idle=800 itb=1 vvt=25 gears=7
bmw-m3-g80|BMW|M3 Competition (G80)|2021|p|i6|84 90 9.3 7200|510@6250|650@2750-5500|1805 250|air=turbo boost=1.4|idle=750 gears=8
bmw-330i|BMW|330i (G20)|2018|d|i4|82 94.6 10.2 6800|258@5500|400@1550-4400|1545 250|air=turbo boost=1.3|idle=720 gears=8
bmw-320d|BMW|320d (G20)|2018|d|i4|84 90 16.5 5000|190@4000|400@1750-2500|1530 235|air=turbo boost=1.8 fuel=diesel|idle=720 gears=8
bmw-m3-e30|BMW|M3 (E30)|1986|c|i4|93.4 84 10.5 7250|195@6750|240@4750|1200 235||idle=880 itb=1 gears=5
bmw-m3-e36|BMW|M3 (E36)|1992|p|i6|86 85.8 10.8 7200|286@7000|320@3600|1460 250||idle=800 itb=1 vvt=20 gears=5
bmw-m5-e39|BMW|M5 (E39)|1998|p|v8|94 89 11 7000|400@6600|500@3800|1795 250||idle=700 itb=1 vvt=25
bmw-m5-f90|BMW|M5 (F90)|2017|p|v8|89 88.3 10 7200|600@6200|750@1800-5600|1930 305|drive=awd air=turbo boost=1.2|idle=650 gears=8
bmw-m2-g87|BMW|M2 (G87)|2022|p|i6|84 90 9.3 7200|460@6250|550@2650-5870|1725 250|air=turbo boost=1.1|idle=750 gears=8
bmw-m140i|BMW|M140i|2016|p|i6|82 94.6 11 7000|340@5500|500@1520-4500|1525 250|air=turbo boost=0.9|idle=700 gears=8
bmw-118i|BMW|118i|2019|d|i3|82 94.6 11 6500|140@5000|220@1480-4200|1395 213|drive=fwd air=turbo boost=0.9|idle=800 gears=7
bmw-118d|BMW|118d|2019|d|i4|84 90 16.5 5000|150@4000|350@1750-2500|1430 216|drive=fwd fuel=diesel air=turbo boost=1.4|idle=750 gears=8
bmw-x5-30d|BMW|X5 xDrive30d|2018|d|i6|84 90 16.5 5000|265@4000|620@2000-2500|2110 230|drive=awd fuel=diesel air=turbo boost=1.7|idle=650 gears=8 cda=0.95
bmw-m1|BMW|M1|1978|c|i6|93.4 84 9 7000|277@6500|330@5000|1300 262|place=mid|idle=950 itb=1 cat=0 gears=5
bmw-2002-turbo|BMW|2002 Turbo|1973|c|i4|89 80 6.9 6500|170@5800|240@4000|1080 211|heads=2 air=turbo boost=0.55|idle=900 cat=0 gears=4 bov=0
bmw-i8|BMW|i8 (3 cylinders)|2014|p|i3|82 94.6 9.5 6500|231@5800|320@3700|1485 250|place=mid drive=awd air=turbo boost=1.5|idle=850
bmw-m3-gtr|BMW|M3 GTR (E46)|2001|r|v8f|94 72 12 8500|450@7500|480@5500|1120 300|exhaust=open down=1.2 box=seq|idle=1300 itb=1 cat=0
bmw-m4-f82|BMW|M4 (F82)|2014|p|i6|84 89.6 10.2 7600|431@7000|550@1850-5500|1497 250|air=turbo boost=1.2 box=dct|idle=750 gears=7
bmw-m5-e28|BMW|M5 (E28)|1985|c|i6|93.4 84 10.5 6900|286@6500|340@4500|1430 245||idle=850 itb=1 cat=0 gears=5
bmw-m5-e34|BMW|M5 (E34) 3.8|1991|c|i6|94.6 90 10.5 7250|340@6900|400@4750|1650 250||idle=850 itb=1
bmw-m5-f10|BMW|M5 (F10)|2011|p|v8|89 88.3 10 7200|560@6500|680@1500-5750|1870 250|air=turbo boost=0.9 box=dct|idle=650 gears=7
bmw-1m|BMW|1 Series M Coupé|2011|p|i6|84 89.6 10.2 7000|340@5900|450@1500-4500|1495 250|air=turbo boost=0.8|idle=750
bmw-z3-m-coupe|BMW|Z3 M Coupé|1998|p|i6|86.4 91 11.3 7600|321@7400|350@3250|1390 250||idle=870 itb=1 vvt=20 gears=5
bmw-m340i|BMW|M340i xDrive (G20)|2019|p|i6|82 94.6 11 7000|374@6000|500@1850-5000|1670 250|drive=awd air=turbo boost=1.1 box=auto|idle=700 gears=8
bmw-335i-e92|BMW|335i (E92)|2006|p|i6|84 89.6 10.2 7000|306@5800|400@1300-5000|1525 250|air=turbo boost=0.6|idle=700
bmw-330i-e46|BMW|330i (E46)|2000|d|i6|84 89.6 10.2 6500|231@5900|300@3500|1430 250||idle=700 vvt=20 gears=5
bmw-328i-e36|BMW|328i (E36)|1995|d|i6|84 84 10.2 6500|193@5300|280@3950|1395 236||idle=700 gears=5
bmw-325i-e30|BMW|325i (E30)|1985|c|i6|84 75 9.7 6500|170@5800|226@4000|1200 217|heads=2|idle=750 gears=5
bmw-850csi|BMW|850CSi|1992|c|v12|86 80 9.8 6400|380@5300|550@4000|1865 250|heads=2|idle=700
bmw-m760li|BMW|M760Li V12|2016|p|v12|89 88.3 10 6500|610@5500|800@1550-5000|2180 305|drive=awd air=turbo boost=0.7 box=auto|idle=550 gears=8
bmw-330d-e46|BMW|330d (E46)|2003|d|i6|84 90 17 4800|204@4000|410@1500-3250|1520 242|fuel=diesel air=turbo boost=1.2|idle=720
bmw-535d-e60|BMW|535d (E60)|2004|d|i6|84 90 16.5 4900|272@4400|560@2000|1660 250|fuel=diesel air=turbo boost=1.8 box=auto|idle=700
bmw-m550d|BMW|M550d xDrive|2012|p|i6|84 90 16 5400|381@4200|740@2000-3000|1870 250|drive=awd fuel=diesel air=turbo boost=2.2 box=auto|idle=700 gears=8
bmw-2002-tii|BMW|2002 tii|1971|c|i4|89 80 9.5 6700|130@5800|178@4500|1010 190|heads=2|idle=900 cat=0 gears=4
bmw-3-0-csl|BMW|3.0 CSL|1973|c|i6|89.25 84 9.5 6500|206@5600|286@4200|1270 220|heads=2|idle=850 cat=0 gears=4
bmw-507|BMW|507|1956|c|v8|82 75 7.8 5700|150@5000|235@4000|1330 200|heads=2|idle=750 cat=0 gears=4 ca50=8 thrDia=38.2 headFlow=0.665 friction=1.797 inDur=237 exDur=237 runLen=420 lamFull=0.8
bmw-isetta|BMW|Isetta 300|1956|c|i1|72 73 7 6000|13@5200|18@4600|360 85|place=rear heads=2 exhaust=quiet|idle=1000 cat=0 gears=4
bmw-v12-lmr|BMW|V12 LMR (Le Mans)|1999|r|v12|86 86 11 7500|580@6500|670@4500|900 340|place=mid exhaust=open down=3.4 box=seq|idle=1200 itb=1 cat=0
bmw-m1-procar|BMW|M1 Procar|1979|r|i6|94 84 11.5 9200|470@9000|390@7000|1020 310|place=mid exhaust=open down=1|idle=1500 itb=1 cat=0 gears=5
audi-r8-v10|Audi|R8 V10 performance|2019|s|v10-90|84.5 92.8 12.7 8500|620@8000|580@6600|1595 331|drive=awd front=0.42|idle=900 vvt=25 gears=7
audi-rs-3|Audi|RS 3|2021|p|i5|82.5 92.8 10 7000|400@5800|500@2250-5600|1575 250|drive=awd air=turbo boost=1.5|idle=750 gears=7
audi-rs-6|Audi|RS 6 Avant (C8)|2019|p|v8|86 86 10.1 6800|600@6000|800@2050-4500|2075 250|drive=awd air=turbo boost=1.4|idle=700 gears=8
audi-sport-quattro|Audi|Sport quattro|1984|c|i5|79.3 86.4 8 7200|306@6700|350@3700|1298 250|drive=awd air=turbo boost=1.1|idle=850 cat=0 gears=5
audi-s3|Audi|S3|2020|p|i4|82.5 92.8 9.3 6800|310@5500|400@2000-5450|1575 250|drive=awd air=turbo boost=1.3|idle=750 gears=7
audi-rs-4-b7|Audi|RS 4 (B7)|2005|p|v8|84.5 92.8 12.5 8250|420@7800|430@5500|1650 250|drive=awd|idle=750 vvt=25
audi-r8-v8|Audi|R8 V8|2007|s|v8|84.5 92.8 12.5 8250|420@7800|430@5500|1560 301|place=mid drive=awd|idle=800 vvt=25
audi-a6-50-tdi|Audi|A6 50 TDI|2018|d|v6-90|83 91.4 16 4800|286@3600|620@2250-3000|1825 250|drive=awd fuel=diesel air=turbo boost=1.8|idle=650 gears=8
audi-a1-25-tfsi|Audi|A1 25 TFSI|2018|d|i3|74.5 76.4 10.5 6300|95@5200|175@1500-3500|1105 190|drive=fwd air=turbo boost=0.9|idle=850 gears=5
audi-sport-quattro-s1|Audi|Sport Quattro S1 (Rally)|1985|r|i5|79.3 85.5 7.5 8300|476@7500|480@5500|1090 260|drive=awd air=turbo boost=1.6 exhaust=open down=0.9|idle=1300 cat=0 gears=6 bov=0
audi-quattro-1980|Audi|quattro (1980)|1980|c|i5|79.5 86.4 7 6500|200@5500|285@3500|1290 222|drive=awd air=turbo boost=0.85 heads=2|idle=850 cat=0 gears=5
audi-rs-2|Audi|RS 2 Avant|1994|c|i5|81 86.4 9 7000|315@6500|410@3000|1595 262|drive=awd air=turbo boost=1.2|idle=820
audi-tt-1-8t|Audi|TT 1.8 T quattro|1998|p|i4|81 86.4 8.9 6800|225@5900|280@2200-5500|1465 243|drive=awd air=turbo boost=1|idle=800
audi-s4-b5|Audi|S4 (B5)|1997|p|v6-90|81 86.4 9.3 6800|265@5800|400@1850-3600|1510 250|drive=awd air=turbo boost=0.8|idle=750
audi-rs-6-c5|Audi|RS 6 (C5)|2002|p|v8|84.5 93 9.8 6700|450@5700|560@1950-5600|1840 250|drive=awd air=turbo boost=0.8 box=auto|idle=650 gears=5
audi-rs-6-c6|Audi|RS 6 (C6) V10|2008|p|v10-90|84.5 89 10.5 6800|580@6250|650@1500-6250|2025 250|drive=awd air=turbo boost=0.7 box=auto|idle=650
audi-s8-v10|Audi|S8 (D3) V10|2006|p|v10-90|84.5 92.8 12.5 7100|450@7000|540@3500|1940 250|drive=awd box=auto|idle=650 vvt=20
audi-q7-3-0-tdi|Audi|Q7 3.0 TDI (V6)|2015|d|v6-90|83 91.4 16 4800|272@3750|600@1500-3000|1995 234|drive=awd fuel=diesel air=turbo boost=1.7 box=auto|idle=640 gears=8 cda=0.85
audi-q7-v12-tdi|Audi|Q7 V12 TDI|2008|p|v12|83 91.4 16 4800|500@4000|1000@1750-3250|2635 250|drive=awd fuel=diesel air=turbo boost=1.6 box=auto|idle=600 cda=1.05
audi-a4-2-0-tdi|Audi|A4 2.0 TDI|2015|d|i4|81 95.5 15.5 5000|150@3500|320@1500-3250|1450 219|drive=fwd fuel=diesel air=turbo boost=1.3 box=dct|idle=750 gears=7 lamFull=1.35
audi-a4-1-9-tdi|Audi|A4 1.9 TDI (B5)|1996|d|i4|79.5 95.5 19.5 4800|110@4150|235@1900|1280 196|drive=fwd fuel=diesel air=turbo boost=1 heads=2|idle=850 gears=5 lamFull=1.5
audi-a2-1-4-tdi|Audi|A2 1.4 TDI|2000|d|i3|79.5 95.5 19.5 4800|75@4000|195@2200|990 173|drive=fwd fuel=diesel air=turbo boost=1.1 heads=2|idle=880 gears=5
audi-rs-q8|Audi|RS Q8|2019|p|v8|86 86 10.1 6800|600@6000|800@2200-4500|2315 305|drive=awd air=turbo boost=1.4 box=auto|idle=620 gears=8 cda=0.95
volkswagen-golf-gti|Volkswagen|Golf GTI (Mk8)|2020|p|i4|82.5 92.8 9.6 6700|245@5250|370@1600-4300|1463 250|drive=fwd air=turbo boost=1.3|idle=750
volkswagen-golf-r32|Volkswagen|Golf R32 (Mk5)|2005|p|i6|84 95.9 11.3 6700|250@6300|320@2500-3000|1590 250|drive=awd|idle=750 priUneven=0.25 vvt=25
volkswagen-golf-1-5-tsi|Volkswagen|Golf 1.5 TSI|2019|d|i4|74.5 85.9 10.5 6200|150@5000|250@1500-3500|1340 224|drive=fwd air=turbo boost=1|idle=750
volkswagen-golf-2-0-tdi|Volkswagen|Golf 2.0 TDI|2017|d|i4|81 95.5 16.2 5000|150@3500|340@1750-3000|1390 216|drive=fwd air=turbo boost=1.5 fuel=diesel|idle=780
volkswagen-maggiolino|Volkswagen|Beetle 1600|1971|c|b4|85.5 69 7.5 4800|50@4000|106@2800|870 130|place=rear heads=2|idle=850 cat=0 priUneven=0.2 thrDia=19.4 ca50=24 lamFull=0.84 headFlow=0.8 inDur=182 exDur=182 runLen=400 friction=1.85 gears=4
volkswagen-golf-gti-mk1|Volkswagen|Golf GTI (1976)|1976|c|i4|79.5 80 9.5 6900|110@6100|140@5000|810 182|drive=fwd heads=2|idle=900 cat=0 gears=4
volkswagen-golf-r|Volkswagen|Golf R|2020|p|i4|82.5 92.8 9.3 6800|320@5500|420@2100-5350|1551 250|drive=awd air=turbo boost=1.3|idle=750 gears=7
volkswagen-polo-gti|Volkswagen|Polo GTI|2021|p|i4|82.5 92.8 11.65 6500|207@4800|320@1500-4500|1286 240|drive=fwd air=turbo boost=0.8|idle=750 gears=7
volkswagen-up-gti|Volkswagen|up! GTI|2018|d|i3|74.5 76.4 10.5 6500|115@5200|200@2000-3500|995 196|drive=fwd air=turbo boost=1.1|idle=850
volkswagen-corrado-vr6|Volkswagen|Corrado VR6|1991|c|i6|82 90.3 10 6700|190@5800|245@4200|1240 235|drive=fwd heads=2|idle=850 gears=5
volkswagen-golf-gti-16v|Volkswagen|Golf GTI 16V (Mk2)|1986|c|i4|81 86.4 10 7000|139@6100|168@4600|960 208|drive=fwd|idle=850 cat=0 gears=5
volkswagen-golf-g60|Volkswagen|Golf G60|1990|c|i4|81 86.4 8 6300|160@5600|225@4000|1115 216|drive=fwd air=super boost=0.6 heads=2|idle=850 gears=5 scKind=3
volkswagen-golf-gti-mk5|Volkswagen|Golf GTI (Mk5)|2004|p|i4|82.5 92.8 10.5 7000|200@5500|280@1800-5000|1303 235|drive=fwd air=turbo boost=0.8 box=dct|idle=750
volkswagen-golf-1-9-tdi|Volkswagen|Golf 1.9 TDI (Mk4)|2000|d|i4|79.5 95.5 19 4800|130@4000|310@1900|1330 205|drive=fwd fuel=diesel air=turbo boost=1.4 heads=2|idle=850
volkswagen-polo-1-4-16v|Volkswagen|Polo 1.4 16V (9N)|2001|d|i4|76.5 75.6 10.5 6400|75@5000|126@3800|1030 172|drive=fwd|idle=750 gears=5
volkswagen-lupo-gti|Volkswagen|Lupo GTI|2000|p|i4|76.5 86.9 11.5 7200|125@6500|152@3000|978 205|drive=fwd style=0.35|idle=800 vvt=20
volkswagen-phaeton-v10-tdi|Volkswagen|Phaeton V10 TDI|2003|d|v10-90|81 95.5 18.5 4700|313@3750|750@2000|2270 250|drive=awd fuel=diesel air=turbo boost=1.4 heads=2 box=auto|idle=650
volkswagen-transporter-t1|Volkswagen|Transporter T1 1500|1963|c|b4|83 69 7.8 4600|42@3800|95@2200|1070 105|place=rear heads=2 exhaust=quiet|idle=850 cat=0 gears=4 cda=1.05 thrDia=17.5 ca50=14 headFlow=0.5 friction=2.296 inDur=234 exDur=234 runLen=420 lamFull=0.8
volkswagen-xl1|Volkswagen|XL1 (0.8 TDI)|2013|d|i2-360|81 80.5 16.5 4800|48@4000|120@2000|795 160|place=rear fuel=diesel air=turbo boost=1.3 box=dct|idle=850 gears=7
seat-ibiza-1-0-tsi|SEAT|Ibiza 1.0 TSI 95|2017|d|i3|74.5 76.4 10.5 6300|95@5500|175@1500-3500|1091 182|drive=fwd air=turbo boost=0.9|idle=800
seat-ibiza-cupra-tdi|SEAT|Ibiza Cupra TDI|2004|p|i4|79.5 95.5 18.5 4800|160@3750|330@1900|1250 220|drive=fwd fuel=diesel air=turbo boost=1.5 heads=2|idle=850
skoda-fabia-1-0-mpi|Škoda|Fabia 1.0 MPI|2014|d|i3|74.5 76.4 10.5 6600|75@6200|95@3000-4300|1055 172|drive=fwd|idle=800 gears=5
fiat-panda-1-2|Fiat|Panda 1.2|2012|d|i4|70.8 78.9 11.1 6200|69@5500|102@3000|940 164|drive=fwd heads=2|idle=750 gears=5 ca50=20 thrDia=31.9 headFlow=0.892 friction=1.981 inDur=236 exDur=236 runLen=420 lamFull=0.8
fiat-500-twinair|Fiat|500 TwinAir|2010|d|i2-360|80.5 86 10 6000|85@5500|145@1900-3000|930 173|drive=fwd air=turbo boost=0.9|idle=850 gears=5
fiat-punto-1-3-multijet|Fiat|Grande Punto 1.3 Multijet|2005|d|i4|69.6 82 16.8 4800|95@4000|200@1500-2500|1130 175|drive=fwd air=turbo boost=1.3 fuel=diesel|idle=800 gears=5
fiat-500-1-2|Fiat|500 1.2|2007|d|i4|70.8 78.9 11.1 6300|69@5500|102@3000|865 160|drive=fwd heads=2|idle=800 gears=5
fiat-panda-hybrid|Fiat|Panda 1.0 Hybrid|2020|d|i3|70 86.5 12 6300|70@6000|92@3500|980 164|drive=fwd heads=2|idle=850
fiat-tipo-1-4|Fiat|Tipo 1.4|2015|d|i4|72 84 11.1 6700|95@6000|127@4500|1195 185|drive=fwd|idle=750
fiat-punto-gt|Fiat|Punto GT|1993|c|i4|80.5 67.4 7.8 6500|133@5750|204@3000|1000 200|drive=fwd heads=2 air=turbo boost=0.8|idle=850 gears=5
fiat-uno-turbo|Fiat|Uno Turbo i.e.|1985|c|i4|80.5 63.9 8 6500|105@5750|147@3200|845 200|drive=fwd heads=2 air=turbo boost=0.6|idle=850 cat=0 gears=5
fiat-coupe-20v-turbo|Fiat|Coupé 20V Turbo|1996|c|i5|82 75.6 8.5 6800|220@5750|310@2500|1310 250|drive=fwd air=turbo boost=0.9|idle=850 gears=6
fiat-500-1968|Fiat|500 F (1965)|1965|c|i2-360|67.4 70 7.1 5400|18@4600|30@3000|500 95|place=rear heads=2 exhaust=quiet|idle=800 cat=0 gears=4 thrDia=20 ca50=20 lamFull=0.84
fiat-126|Fiat|126|1972|c|i2-360|73.5 70 7.5 5400|23@4800|39@3400|580 105|place=rear heads=2 exhaust=quiet|idle=800 cat=0 gears=4
fiat-600d|Fiat|600 D|1960|c|i4|62 63.5 7.5 5400|29@4800|54@2800|605 110|place=rear heads=2 exhaust=quiet|idle=800 cat=0 gears=4 thrDia=13.8 ca50=13 headFlow=0.837 friction=1.873 inDur=215 exDur=215 runLen=420 lamFull=0.8
fiat-127|Fiat|127|1971|c|i4|65 68 9 6500|47@6200|62@3500|705 140|drive=fwd heads=2 exhaust=quiet style=0.3|idle=850 cat=0 gears=4 ca50=32 thrDia=31.1 headFlow=1.348 friction=2.68 inDur=215 exDur=215 runLen=420 lamFull=0.8
fiat-124-sport-spider|Fiat|124 Sport Spider 1600|1969|c|i4|80 80 9.8 6800|110@6400|140@3800|960 180|heads=2|idle=900 cat=0 gears=5
fiat-131-abarth|Fiat|131 Abarth|1976|c|i4|84 90 8.1 7000|140@6400|176@3600|980 190||idle=950 cat=0 gears=5
fiat-ritmo-abarth-130-tc|Fiat|Ritmo Abarth 130 TC|1983|c|i4|84 90 9.5 6500|130@5900|176@3600|950 195|drive=fwd heads=2|idle=900 cat=0 gears=5
fiat-tipo-sedicivalvole|Fiat|Tipo 2.0 Sedicivalvole|1991|c|i4|84 90 10.5 7000|148@6250|184@5000|1205 208|drive=fwd|idle=850 gears=5
fiat-barchetta|Fiat|Barchetta|1995|p|i4|82 82.7 10.3 7000|131@6300|164@4300|1060 200|drive=fwd|idle=850 vvt=20 gears=5
fiat-cinquecento-sporting|Fiat|Cinquecento Sporting|1994|d|i4|70 72 9.6 6300|54@5500|86@3250|735 150|drive=fwd heads=2|idle=850 gears=5 ca50=22 thrDia=20.1 headFlow=0.792 friction=1.403 inDur=237 exDur=237 runLen=420 lamFull=0.8
fiat-panda-4x4-1983|Fiat|Panda 4x4 (1983)|1983|c|i4|67.2 68 9.2 6000|48@5600|69@3500|740 135|drive=awd heads=2 exhaust=quiet style=0.2|idle=850 cat=0 gears=5 ca50=31 thrDia=24.6 headFlow=1.022 friction=2.234 inDur=213 exDur=213 runLen=420 lamFull=0.8
fiat-panda-100hp|Fiat|Panda 100HP|2006|p|i4|72 84 10.8 7000|100@6000|131@4250|975 185|drive=fwd|idle=800
fiat-bravo-hgt|Fiat|Bravo HGT 20V|1995|p|i5|82 75.65 10 7000|147@6100|186@4500|1265 213|drive=fwd|idle=800 gears=5
fiat-stilo-abarth|Fiat|Stilo 2.4 Abarth|2001|p|i5|83 90.4 10.5 6700|170@6000|221@3500|1350 215|drive=fwd|idle=780
fiat-dino-spider|Fiat|Dino Spider 2400|1969|c|v6|92.5 60 9 7200|180@6600|216@4600|1220 210|heads=2|idle=950 cat=0 gears=5
fiat-x1-9|Fiat|X1/9 1500|1978|c|i4|86.4 63.9 9.2 6700|85@6000|118@3200|920 180|place=mid heads=2|idle=900 cat=0 gears=5 ca50=20 thrDia=28.3 headFlow=0.825 friction=2.296 inDur=231 exDur=231 runLen=420 lamFull=0.8
fiat-multipla-1-9-jtd|Fiat|Multipla 1.9 JTD|1999|d|i4|82 90.4 18.5 4900|105@4000|203@1500|1370 173|drive=fwd fuel=diesel air=turbo boost=0.9 heads=2|idle=800 gears=5 cda=0.85
fiat-ducato-2-3|Fiat|Ducato 2.3 Multijet|2014|d|i4|88 94 16.2 4600|130@3600|320@1800|2000 155|drive=fwd fuel=diesel air=turbo boost=1.2|idle=780 cda=1.45
fiat-uno-45|Fiat|Uno 45|1985|c|i4|70 64.9 9.5 6000|45@5000|80@2750|700 145|drive=fwd heads=2 exhaust=quiet|idle=850 cat=0 gears=5
abarth-595|Abarth|595 Competizione|2016|p|i4|72 84 9 6500|180@5500|250@3000-4500|1045 225|drive=fwd air=turbo boost=1.4|idle=850 gears=5
abarth-695-biposto|Abarth|695 Biposto|2014|p|i4|72 84 9 6500|190@5500|250@3000|997 230|drive=fwd air=turbo boost=1.5 box=seq|idle=850 gears=5
abarth-grande-punto|Abarth|Grande Punto|2007|p|i4|72 84 9.8 6500|155@5500|230@3000|1185 208|drive=fwd air=turbo boost=1.2|idle=800
abarth-124-spider|Abarth|124 Spider|2016|p|i4|72 84 9.8 6500|170@5500|250@2500|1060 232|air=turbo boost=1.1|idle=800
alfa-romeo-giulia-quadrifoglio|Alfa Romeo|Giulia Quadrifoglio|2016|p|v6-90u|86.5 82 9.3 7300|510@6500|600@2500-5000|1524 307|air=turbo boost=1.5|idle=750 gears=8
alfa-romeo-147-gta|Alfa Romeo|147 GTA|2002|p|v6|93 78 10.5 7000|250@6200|300@4800|1360 246|drive=fwd|idle=800
alfa-romeo-4c|Alfa Romeo|4C|2013|p|i4|83 80.5 9.25 6500|240@6000|350@2200-4250|970 258|place=mid air=turbo boost=1.1|idle=900
alfa-romeo-giulietta-quadrifoglio|Alfa Romeo|Giulietta Quadrifoglio|2014|p|i4|83 80.5 9.25 6500|240@5750|340@2000-4000|1320 244|drive=fwd air=turbo boost=1.1|idle=800
alfa-romeo-giulia-2-0|Alfa Romeo|Giulia 2.0 Turbo|2016|d|i4|84 90 10 6000|200@5000|330@1750-3500|1429 235|air=turbo boost=1|idle=750 gears=8
alfa-romeo-8c-competizione|Alfa Romeo|8C Competizione|2007|s|v8|94 84.5 11.3 7500|450@7000|480@4750|1585 292||idle=850 vvt=20
alfa-romeo-33-stradale|Alfa Romeo|33 Stradale (1967)|1967|c|v8f|78 52.2 10 10000|230@8800|206@7000|700 260|place=mid heads=2|idle=1300 itb=1 cat=0
alfa-romeo-75-v6|Alfa Romeo|75 3.0 V6|1987|c|v6|93 72.6 9.5 6800|188@5800|250@4000|1250 222|heads=2|idle=850 gears=5
alfa-romeo-giulia-gta|Alfa Romeo|Giulia GTA 1600|1965|c|i4|78 82 9.7 6800|115@6000|142@3500|820 185|heads=2|idle=900 cat=0 gears=5
alfa-romeo-155-v6-ti|Alfa Romeo|155 V6 TI (DTM)|1993|r|v6|93 61.3 12.5 12000|420@11800|294@9000|1040 300|drive=awd exhaust=open down=1.3 style=0.75|idle=2200 itb=1 cat=0
alfa-romeo-giulia-gtam|Alfa Romeo|Giulia GTAm|2020|p|v6-90|86.5 82 9.3 7300|540@6500|600@2500-5500|1580 300|air=turbo boost=1.6 box=auto down=0.5|idle=700 gears=8
alfa-romeo-spider-duetto|Alfa Romeo|Spider 1600 "Duetto"|1966|c|i4|78 82 9 6500|109@6000|139@2800|990 185|heads=2|idle=900 cat=0 gears=5
alfa-romeo-montreal|Alfa Romeo|Montreal|1970|c|v8|80 64.5 9 7000|200@6500|235@4750|1270 220|heads=2|idle=950 cat=0 gears=5
alfa-romeo-alfasud-ti|Alfa Romeo|Alfasud ti 1.5|1978|c|b4|84 67.2 9 6500|85@5800|121@3500|890 165|drive=fwd heads=2|idle=900 cat=0 gears=5
alfa-romeo-33-16v|Alfa Romeo|33 1.7 16V|1990|c|b4|87 72 9.5 7200|137@6500|161@4600|970 208|drive=fwd|idle=900 cat=0 gears=5
alfa-romeo-sz|Alfa Romeo|SZ|1989|c|v6|93 72.6 10 7000|210@6200|245@4500|1260 245|heads=2|idle=900 cat=0 gears=5
alfa-romeo-gtv6|Alfa Romeo|GTV6 2.5|1980|c|v6|88 68.3 9 6500|160@5600|213@4000|1210 205|heads=2|idle=900 cat=0 gears=5
alfa-romeo-brera-3-2|Alfa Romeo|Brera 3.2 JTS V6|2006|p|v6|89 85.6 11.25 7000|260@6300|322@4500|1540 244|drive=awd|idle=750 vvt=25
alfa-romeo-mito-quadrifoglio|Alfa Romeo|MiTo Quadrifoglio Verde|2009|p|i4|72 84 9.8 6500|170@5500|250@2500|1145 219|drive=fwd air=turbo boost=1.1|idle=800
alfa-romeo-156-2-4-jtd|Alfa Romeo|156 2.4 JTD|1997|d|i5|82 90.4 18.5 4900|136@4200|304@2000|1350 203|drive=fwd fuel=diesel air=turbo boost=1.1 heads=2|idle=800 gears=5
alfa-romeo-giulia-2-2-diesel|Alfa Romeo|Giulia 2.2 Diesel|2016|d|i4|83 99 15.5 4900|180@3750|450@1750|1449 230|fuel=diesel air=turbo boost=1.8 box=auto|idle=750 gears=8
alfa-romeo-33-tt-12|Alfa Romeo|33 TT 12|1975|r|f12|77 53.6 11 11800|500@11500|325@9000|750 320|place=mid exhaust=open down=1.2|idle=1900 itb=1 cat=0 gears=5
alfa-romeo-159|Alfa Romeo|159 "Alfetta" (Formula 1)|1951|r|i8|58 70 7 9600|425@9300|340@7500|780 305|air=super boost=2.4 exhaust=open heads=2 down=0 fuel=methanol style=0.95|idle=1800 cat=0 gears=4 scKind=0
lancia-delta-integrale|Lancia|Delta HF Integrale Evo|1991|c|i4|84 90 8 6500|210@5750|300@3500|1300 220|drive=awd air=turbo boost=1|idle=850 cat=0 gears=5
lancia-stratos|Lancia|Stratos|1973|c|v6|92.5 60 9 7800|190@7000|226@4000|980 230|place=mid heads=2|idle=950 cat=0 gears=5
lancia-037|Lancia|037 Stradale|1982|c|i4|84 90 7.5 7500|205@7000|226@5000|1170 220|place=mid air=super boost=0.5|idle=950 cat=0 gears=5 scKind=0
lancia-ypsilon-1-2|Lancia|Ypsilon 1.2|2011|d|i4|70.8 78.9 11.1 6300|69@5500|102@3000|965 163|drive=fwd heads=2|idle=800 gears=5
lancia-thema-8-32|Lancia|Thema 8.32|1986|c|v8|81 71 10.5 7200|215@6750|285@4500|1400 240|drive=fwd|idle=850 cat=0 gears=5
lancia-delta-s4|Lancia|Delta S4 Stradale|1985|c|i4|88.5 71.5 7.6 7800|250@6750|291@4500|1200 225|place=mid drive=awd air=turbo boost=0.9|idle=1000 cat=0 gears=5
lancia-delta-s4-rally|Lancia|Delta S4 (Rally)|1985|r|i4|88.5 71.5 7 9000|480@8400|460@5500|890 250|place=mid drive=awd air=turbo boost=2 exhaust=open down=0.9|idle=1300 cat=0 gears=5 bov=0
lancia-fulvia-hf|Lancia|Fulvia Coupé 1.6 HF|1969|c|i4v|82 75 10.5 6700|115@6000|153@4500|850 180|drive=fwd heads=2 style=0.5|idle=950 cat=0 gears=5
lancia-beta-montecarlo|Lancia|Beta Montecarlo|1975|c|i4|84 90 8.9 6500|120@6000|171@3400|1040 193|place=mid heads=2|idle=900 cat=0 gears=5
lancia-y10-turbo|Lancia|Y10 Turbo|1985|c|i4|76 57.8 8 6500|85@5750|123@2750|790 180|drive=fwd air=turbo boost=0.7 heads=2|idle=900 cat=0 gears=5 bov=0
lancia-aurelia-b20|Lancia|Aurelia B20 GT|1953|c|v6|78 85.5 8 5600|118@5000|182@3500|1210 185|heads=2|idle=800 cat=0 gears=4 ca50=15 thrDia=58.5 headFlow=1.183 friction=2.589 inDur=239 exDur=239 runLen=420 lamFull=0.8
lancia-delta-1-6-multijet|Lancia|Delta 1.6 Multijet|2008|d|i4|79.5 80.5 16.5 4900|120@4000|300@1500|1430 195|drive=fwd fuel=diesel air=turbo boost=1.5|idle=780
renault-clio-tce-90|Renault|Clio TCe 90|2019|d|i3|72.2 81.3 11 6000|90@5000|160@2100-3750|1115 180|drive=fwd air=turbo boost=0.8|idle=800 gears=5
renault-clio-dci-90|Renault|Clio 1.5 dCi 90|2012|d|i4|76 80.5 15.5 5000|90@4000|220@1750-2500|1071 180|drive=fwd air=turbo boost=1.2 fuel=diesel|idle=800 gears=5
renault-clio-williams|Renault|Clio Williams|1993|c|i4|82.7 93 10 7000|147@6100|175@4500|990 215|drive=fwd|idle=950 gears=5
renault-clio-rs-200|Renault|Clio RS 200|2009|p|i4|82.7 93 11.5 7500|201@7100|215@5400|1204 225|drive=fwd|idle=900
renault-megane-rs-trophy|Renault|Mégane RS Trophy|2018|p|i4|79.7 90.1 8.9 7000|300@6000|420@2900-4800|1419 262|drive=fwd air=turbo boost=1.4|idle=800
renault-5-turbo|Renault|5 Turbo|1980|c|i4|76 77 7 6500|160@6000|221@3250|970 200|place=mid heads=2 air=turbo boost=0.86|idle=900 cat=0 gears=5 bov=0
renault-twingo-1-2|Renault|Twingo 1.2 16V|2007|d|i4|69 76.8 9.8 6300|75@5500|107@4250|950 170|drive=fwd|idle=750 gears=5
renault-megane-dci-110|Renault|Mégane 1.5 dCi 110|2016|d|i4|76 80.5 15.5 5000|110@4000|260@1750-2500|1318 187|drive=fwd heads=2 fuel=diesel air=turbo boost=1.4|idle=780
renault-5-gt-turbo|Renault|5 GT Turbo|1987|c|i4|76 77 7.9 6500|120@5750|165@3750|830 204|drive=fwd air=turbo boost=0.7 heads=2|idle=900 cat=0 gears=5
renault-4-gtl|Renault|4 GTL|1978|c|i4|70 72 9.5 5000|34@4000|74@2500|720 120|drive=fwd heads=2 exhaust=quiet|idle=750 cat=0 gears=4 thrDia=14.7 ca50=15 headFlow=0.582 friction=2.194 inDur=221 exDur=221 runLen=420 lamFull=0.8
renault-twingo-1993|Renault|Twingo 1.2 (1993)|1993|d|i4|74 72 9.2 5900|55@5300|90@2800|790 150|drive=fwd heads=2|idle=800 gears=5 ca50=17 thrDia=19.9 headFlow=0.742 friction=1.584 inDur=239 exDur=239 runLen=420 lamFull=0.8
renault-twingo-rs|Renault|Twingo RS 133|2008|p|i4|78.5 82.5 11 7100|133@6750|160@4400|1049 201|drive=fwd|idle=800 vvt=20 gears=5
renault-clio-v6|Renault|Clio V6 (Phase 2)|2003|p|v6|87 82.6 11.4 7300|255@7150|300@4650|1400 245|place=mid|idle=780 vvt=20
renault-clio-rs-220|Renault|Clio RS 220 Trophy|2015|p|i4|79.7 81.1 10.5 6800|220@6050|260@2000-5600|1204 235|drive=fwd air=turbo boost=1.2 box=dct|idle=800
renault-megane-r26-r|Renault|Mégane RS R26.R|2008|p|i4|82.7 93 9 6500|230@5500|310@3000|1220 237|drive=fwd air=turbo boost=1|idle=780
renault-espace-f1|Renault|Espace F1|1995|r|v10-68|93 51.5 13 14800|800@14300|405@11800|1300 312|place=mid exhaust=open down=1.5 box=seq|idle=3000 itb=1 cat=0 cda=0.95
renault-r25|Renault|R25 (Formula 1)|2005|r|v10|98 39.7 13 19200|880@18700|355@15500|605 340|place=mid exhaust=open down=4.8 box=seq|idle=4500 itb=1 cat=0 gears=7
dacia-sandero-sce-75|Dacia|Sandero SCe 75|2016|d|i3|71 84.1 10.5 6500|75@6300|97@4250|1010 158|drive=fwd|idle=800 gears=5
dacia-duster-tce-130|Dacia|Duster TCe 130|2019|d|i4|72.2 81.3 10.5 6200|130@5000|240@1600-3500|1234 191|drive=fwd air=turbo boost=1|idle=750
peugeot-208-puretech-100|Peugeot|208 PureTech 100|2019|d|i3|75 90.5 10.5 6000|100@5500|205@1750-3000|1090 188|drive=fwd air=turbo boost=1.1|idle=800
peugeot-205-gti|Peugeot|205 GTI 1.9|1986|c|i4|83 88 9.6 6600|130@6000|165@4750|875 206|drive=fwd heads=2|idle=850 cat=0 gears=5
peugeot-308-gti|Peugeot|308 GTi 270|2015|p|i4|77 85.8 9.2 6700|270@6000|330@1900-5000|1205 250|drive=fwd air=turbo boost=1.4|idle=800
peugeot-206-1-4-hdi|Peugeot|206 1.4 HDi|2001|d|i4|73.7 82 18 5000|68@4000|160@1750|980 168|drive=fwd heads=2 fuel=diesel air=turbo boost=0.9|idle=780 gears=5
peugeot-3008-bluehdi-130|Peugeot|3008 BlueHDi 130|2018|d|i4|75 84.8 16.5 5000|130@3750|300@1750-2500|1320 192|drive=fwd fuel=diesel air=turbo boost=1.5|idle=750 gears=8
peugeot-106-rallye|Peugeot|106 Rallye 1.3|1993|c|i4|75 73.2 10.2 7500|100@7200|108@5400|826 190|drive=fwd heads=2|idle=950 gears=5
peugeot-206-rc|Peugeot|206 RC|2003|p|i4|85 88 11 7400|177@7000|202@4750|1100 220|drive=fwd|idle=800 vvt=20 gears=5
peugeot-306-gti-6|Peugeot|306 GTI-6|1996|c|i4|86 86 10.8 7300|167@6500|193@5500|1199 220|drive=fwd|idle=850
peugeot-205-t16|Peugeot|205 Turbo 16|1984|c|i4|83 82 6.5 7800|200@6750|255@4000|1145 210|place=mid drive=awd air=turbo boost=0.75|idle=950 cat=0 gears=5
peugeot-205-t16-evo-2|Peugeot|205 Turbo 16 Evo 2 (Rally)|1985|r|i4|83 82 7 8200|430@7500|490@5500|910 240|place=mid drive=awd air=turbo boost=1.8 exhaust=open down=0.9|idle=1300 cat=0 gears=5 bov=0
peugeot-208-gti|Peugeot|208 GTi|2013|p|i4|77 85.8 10.5 6500|200@5800|275@1700-4500|1160 230|drive=fwd air=turbo boost=1.1|idle=780
peugeot-504|Peugeot|504 2.0|1970|c|i4|88 81 8.4 5800|93@5200|164@3000|1200 167|heads=2 exhaust=quiet|idle=800 cat=0 gears=4
peugeot-406-coupe-v6|Peugeot|406 Coupé 3.0 V6|1997|p|v6|87 82.6 10.9 6500|194@5500|267@4000|1455 235|drive=fwd|idle=700 gears=5
citroen-c3-puretech-83|Citroën|C3 PureTech 83|2016|d|i3|75 90.5 11 6300|83@5750|118@2750|1055 168|drive=fwd|idle=800 vvt=20 gears=5
citroen-saxo-vts|Citroën|Saxo VTS|1997|c|i4|78.5 82 10.8 7200|120@6600|145@5200|935 205|drive=fwd|idle=850 gears=5
citroen-2cv|Citroën|2CV 6|1970|c|b2|74 70 8.5 6600|29@5750|39@3500|560 115|drive=fwd heads=2 exhaust=quiet|idle=800 cat=0 gears=4 cda=0.8 ca50=24 thrDia=37.9 headFlow=1.6 friction=2.8 inDur=204 exDur=204 runLen=420 lamFull=0.8
citroen-ds-21|Citroën|DS 21|1965|c|i4|90 85.5 8.75 5900|109@5500|174@3000|1280 178|drive=fwd heads=2 exhaust=quiet|idle=800 cat=0 gears=4
citroen-sm|Citroën|SM|1970|c|v6-90u|87 75 9 6500|170@5500|230@4000|1450 220|drive=fwd heads=2|idle=900 cat=0 gears=5
citroen-xsara-picasso-hdi|Citroën|Xsara Picasso 2.0 HDi|1999|d|i4|85 88 18 4900|90@4000|205@1900|1300 175|drive=fwd fuel=diesel air=turbo boost=0.8 heads=2|idle=800 gears=5
citroen-xsara-wrc|Citroën|Xsara WRC|2001|r|i4|85 88 9 7500|315@5500|570@2750|1230 230|drive=awd air=turbo boost=3 exhaust=open down=0.8 box=seq|idle=1500 cat=0
citroen-traction-avant|Citroën|Traction Avant 11|1938|c|i4|78 100 6.2 4500|56@4250|127@2200|1120 118|drive=fwd heads=2 exhaust=quiet|idle=650 cat=0 gears=4 cda=0.95 ca50=8 thrDia=20.7 headFlow=1.027 friction=1.608 inDur=225 exDur=225 runLen=420 lamFull=0.8
opel-corsa-1-2|Opel|Corsa 1.2 75|2019|d|i3|75 90.5 11 6200|75@5750|118@2750|1055 174|drive=fwd|idle=800 vvt=20 gears=5
opel-corsa-opc|Opel|Corsa OPC|2007|p|i4|79 81.5 8.8 6500|192@5850|230@1980-5800|1203 225|drive=fwd air=turbo boost=0.9|idle=800
opel-kadett-gsi-16v|Opel|Kadett GSi 16V|1988|c|i4|86 86 10.5 6800|150@6000|196@4800|1000 217|drive=fwd|idle=900 gears=5
opel-gt|Opel|GT 1900|1968|c|i4|93 69.8 9 6100|90@5100|146@2500-3100|845 185|heads=2|idle=850 cat=0 gears=4
opel-manta-400|Opel|Manta 400|1981|c|i4|95 85 10 6700|144@5200|210@3800|1120 210||idle=900 cat=0 gears=5
opel-lotus-omega|Opel|Lotus Omega|1990|c|i6|95.3 84.5 8.2 6800|377@5200|568@4200|1655 283|air=turbo boost=0.7|idle=850
opel-calibra-turbo|Opel|Calibra Turbo 4x4|1992|c|i4|86 86 9 6700|204@5600|280@2400|1400 245|drive=awd air=turbo boost=0.7|idle=850
opel-speedster|Opel|Speedster 2.2|2000|p|i4|86 94.6 10 6700|147@5800|203@4000|870 217|place=mid|idle=800 gears=5
opel-astra-opc|Opel|Astra OPC (J)|2012|p|i4|86 86 9.3 6700|280@5300|400@2450-4000|1475 250|drive=fwd air=turbo boost=1.5|idle=800
opel-insignia-opc|Opel|Insignia OPC 2.8 V6|2009|p|v6|89 74.8 9.5 6500|325@5250|435@4500-5250|1810 250|drive=awd air=turbo boost=0.9|idle=700
opel-astra-1-6-cdti|Opel|Astra 1.6 CDTI|2015|d|i4|79.7 80.1 16 4900|110@3500|300@1750-2000|1350 195|drive=fwd fuel=diesel air=turbo boost=1.4|idle=780
toyota-yaris-hybrid|Toyota|Yaris Hybrid|2020|d|i3|80.5 97.6 14 6000|92@5500|120@3600-4800|1085 175|drive=fwd cvt=1|idle=950 lamFull=1 vvt=0 inCtr=138 inDur=200 exDur=166 headFlow=1.2 friction=0.8 runLen=300
toyota-corolla-hybrid|Toyota|Corolla 1.8 Hybrid|2019|d|i4|80.5 88.3 13 5600|98@5200|142@3600|1370 180|drive=fwd cvt=1|idle=950 lamFull=1 vvt=0 inCtr=134 inDur=200 exDur=172 headFlow=1.2 friction=1.42 runLen=300
toyota-gr-yaris|Toyota|GR Yaris|2020|p|i3|87.5 89.7 10.5 7200|261@6500|360@3000-4600|1280 230|drive=awd air=turbo boost=1.6|idle=850
toyota-supra-a80|Toyota|Supra Turbo (A80)|1993|c|i6|86 86 8.5 6800|330@5600|440@4000|1570 250|air=turbo boost=0.9|idle=750
toyota-gr86|Toyota|GR86|2021|p|b4|94 86 12.5 7400|234@7000|250@3700|1276 226||idle=750 vvt=25
toyota-gt86|Toyota|GT86|2012|p|b4|86 86 12.5 7400|200@7000|205@6400|1240 226||idle=750 vvt=25
toyota-gr-supra|Toyota|GR Supra|2019|p|i6|82 94.6 11 7000|340@5800|500@1600-4500|1495 250|air=turbo boost=0.95|idle=700 gears=8
toyota-corolla-ae86|Toyota|Corolla GT AE86|1983|c|i4|81 77 9.4 7600|124@6600|142@5200|940 195||idle=850 gears=5
toyota-mr2-turbo|Toyota|MR2 Turbo (SW20)|1994|c|i4|86 86 8.5 7000|245@6000|304@4000|1270 240|place=mid air=turbo boost=0.9|idle=850 gears=5
toyota-celica-gt-four|Toyota|Celica GT-Four (ST205)|1994|c|i4|86 86 8.5 7000|242@6000|302@4000|1390 245|drive=awd air=turbo boost=0.9|idle=850 gears=5
toyota-2000gt|Toyota|2000GT|1967|c|i6|75 75 8.4 7000|150@6600|175@5000|1120 220|heads=2|idle=850 cat=0 gears=5
toyota-aygo|Toyota|Aygo 1.0|2005|d|i3|71 84 10.5 6500|68@6000|93@3600|800 157|drive=fwd|idle=800 gears=5
toyota-supra-mk3|Toyota|Supra 3.0 Turbo (A70)|1986|c|i6|83 91 8.4 6700|235@5600|344@4000|1550 245|air=turbo boost=0.5|idle=700 gears=5
toyota-chaser-jzx100|Toyota|Chaser Tourer V (JZX100)|1996|c|i6|86 71.5 9 7200|280@6200|378@2400|1470 250|air=turbo boost=0.75|idle=700 vvt=20 gears=5
toyota-mr2-roadster|Toyota|MR2 Roadster|1999|p|i4|79 91.5 10 6900|140@6400|170@4400|995 210|place=mid|idle=780 vvt=20 gears=5
toyota-starlet-glanza|Toyota|Starlet Glanza V|1996|p|i4|74 77.4 8.5 7200|135@6400|157@4800|920 200|drive=fwd air=turbo boost=0.65|idle=850 gears=5
toyota-land-cruiser-200|Toyota|Land Cruiser 200 4.5 D-4D|2007|d|v8|86 96 16.8 4200|286@3600|650@1600-2800|2650 210|drive=awd fuel=diesel air=turbo boost=1 box=auto|idle=650 cda=1.35
toyota-land-cruiser-bj40|Toyota|Land Cruiser BJ40 3.0 D|1974|c|i4|95 105 21 4000|80@3600|191@2200|1650 120|drive=awd fuel=diesel heads=2 exhaust=quiet|idle=650 cat=0 gears=4 cda=1.5 lamFull=1.35
toyota-hilux-2-4|Toyota|Hilux 2.4 D-4D|2016|d|i4|92 90 15.6 4400|150@3400|400@1600-2000|1950 170|drive=awd fuel=diesel air=turbo boost=1.4|idle=800 cda=1.25
toyota-camry-v6|Toyota|Camry 3.5 V6|2018|d|v6|94 83 11.8 6700|305@6600|362@4700|1600 217|drive=fwd box=auto|idle=650 vvt=25 gears=8
toyota-century-v12|Toyota|Century V12|1997|d|v12|81 80.8 10.5 6000|280@5200|461@4000|1990 210|box=auto|idle=550 vvt=20 gears=4 cda=0.85
nissan-gt-r|Nissan|GT-R (R35)|2016|s|v6|95.5 88.4 9 7100|570@6800|637@3300-5800|1752 315|drive=awd air=turbo boost=1.1|idle=800
nissan-skyline-gt-r-r34|Nissan|Skyline GT-R (R34)|1999|c|i6|86 73.7 8.5 8000|280@6800|392@4400|1560 250|drive=awd air=turbo boost=0.9|idle=950 itb=1
nissan-qashqai-1-3|Nissan|Qashqai 1.3 DIG-T|2018|d|i4|72.2 81.4 10.5 6200|140@5000|240@1600-3500|1375 193|drive=fwd air=turbo boost=1|idle=750
nissan-370z|Nissan|370Z|2009|p|v6|95.5 86 11 7500|328@7000|363@5200|1496 250||idle=750 vvt=25
nissan-350z|Nissan|350Z|2002|p|v6|95.5 81.4 10.3 6600|280@6200|363@4800|1525 250||idle=700 vvt=20
nissan-silvia-s15|Nissan|Silvia Spec-R (S15)|1999|c|i4|86 86 8.5 7200|250@6400|275@4800|1240 240|air=turbo boost=0.7|idle=850
nissan-z|Nissan|Z|2022|p|v6|86 86 10.3 7000|405@6400|475@1600-5600|1610 250|air=turbo boost=0.9|idle=700
nissan-240z|Nissan|240Z|1969|c|i6|83 73.7 9 7000|130@5600|196@4400|1044 200|heads=2|idle=800 cat=0 gears=5
nissan-skyline-gt-r-r32|Nissan|Skyline GT-R (R32)|1989|c|i6|86 73.7 8.5 8000|280@6800|353@4400|1430 250|drive=awd air=turbo boost=0.7|idle=950 itb=1 gears=5
nissan-skyline-gt-r-hakosuka|Nissan|Skyline 2000 GT-R (Hakosuka)|1969|c|i6|82 62.8 9.5 7700|160@7000|177@5600|1120 200|style=0.5|idle=1000 itb=1 cat=0 gears=5
nissan-180sx|Nissan|180SX Type X|1991|c|i4|86 86 8.5 7500|205@6000|275@4000|1220 230|air=turbo boost=0.65|idle=800 gears=5
nissan-300zx|Nissan|300ZX Twin Turbo (Z32)|1989|c|v6|87 83 8.5 7000|283@6400|371@3600|1585 250|air=turbo boost=0.7|idle=750 gears=5
nissan-micra-1-0|Nissan|Micra 1.0 (K11)|1992|d|i4|71 63 9.5 6700|54@6000|79@4000|810 145|drive=fwd style=0.25|idle=750 gears=5
nissan-patrol-4-2-d|Nissan|Patrol 4.2 D (Y60)|1989|c|i6|96 96 22.7 4500|116@4000|264@2000|2200 145|drive=awd fuel=diesel heads=2 exhaust=quiet|idle=650 cat=0 gears=5 cda=1.4 lamFull=1.5
honda-nsx|Honda|NSX 3.0|1990|c|v6-90|90 78 10.2 8000|274@7300|284@5400|1370 270|place=mid|idle=800 vvl=1 vvlRpm=5800 gears=5
honda-s2000|Honda|S2000|1999|p|i4|87 84 11 9000|240@8300|208@7500|1260 241||idle=900 vvl=1 vvlRpm=5850
honda-civic-type-r|Honda|Civic Type R (FL5)|2022|p|i4|86 85.9 9.8 7000|329@6500|420@2200-4000|1429 275|drive=fwd air=turbo boost=1.6|idle=800
honda-civic-1-5-turbo|Honda|Civic 1.5 Turbo|2017|d|i4|73 89.5 10.6 6500|182@5500|240@1900-5000|1340 220|drive=fwd air=turbo boost=1.1|idle=750
honda-integra-type-r|Honda|Integra Type R (DC2)|1995|c|i4|81 87.2 11.1 8600|190@7900|178@7300|1140 233|drive=fwd|idle=900 vvl=1 vvlRpm=6000 gears=5
honda-civic-type-r-ek9|Honda|Civic Type R (EK9)|1997|c|i4|81 77.4 10.8 8900|185@8200|160@7500|1050 225|drive=fwd|idle=900 vvl=1 vvlRpm=6200 gears=5
honda-civic-type-r-ep3|Honda|Civic Type R (EP3)|2001|p|i4|86 86 11 8100|200@7400|196@5900|1204 235|drive=fwd|idle=800 vvl=1 vvlRpm=5900
honda-nsx-2016|Honda|NSX (V6, 2016)|2016|s|v6-75|91 89.5 10 7500|507@7000|550@2000-6000|1763 308|place=mid drive=awd air=turbo boost=1.05|idle=850 gears=8
honda-s800|Honda|S800|1966|c|i4|60 70 9.2 8700|70@8000|66@6000|755 160|heads=2|idle=1000 itb=1 cat=0 gears=4
honda-crx-vtec|Honda|CRX 1.6i-VT|1989|c|i4|81 77.4 10.2 8200|150@7600|144@7100|1010 215|drive=fwd|idle=850 vvl=1 vvlRpm=5200 gears=5
honda-accord-type-r|Honda|Accord Type R|1998|p|i4|87 90.7 11 7700|212@7200|215@6700|1310 228|drive=fwd|idle=850 vvl=1 vvlRpm=5800 gears=5
honda-civic-type-r-fd2|Honda|Civic Type R (FD2)|2007|p|i4|86 86 11.7 8500|225@8000|215@6100|1270 240|drive=fwd|idle=850 vvl=1 vvlRpm=5800
honda-beat|Honda|Beat|1991|c|i3|66 64 10 8500|64@8100|60@7000|760 135|place=mid|idle=1000 itb=1 gears=5
honda-jazz-1-4|Honda|Jazz 1.4|2001|d|i4|73 80 10.8 6300|83@5700|119@2800|1000 170|drive=fwd heads=2 style=0.25|idle=750 gears=5
honda-cr-v-i-dtec|Honda|CR-V 2.2 i-DTEC|2010|d|i4|85 96.9 16.3 4900|150@4000|350@2000-2750|1700 190|drive=awd fuel=diesel air=turbo boost=1.2|idle=780 cda=0.95
mazda-mx-5|Mazda|MX-5 2.0|2018|p|i4|83.5 91.2 13 7500|184@7000|205@4000|1070 219||idle=800 vvt=30
mazda-mx-5-na|Mazda|MX-5 (NA)|1989|c|i4|78 83.6 9.4 7200|115@6500|135@5500|955 195||idle=850 gears=5 vvt=0
mazda-3-mps|Mazda|3 MPS|2006|p|i4|87.5 94 9.5 6700|260@5500|380@3000|1385 250|drive=fwd air=turbo boost=1.05|idle=750
mazda-cx-5-2-2d|Mazda|CX-5 2.2 D|2012|d|i4|86 94.3 14 5200|150@4500|380@1800-2600|1520 202|drive=fwd fuel=diesel air=turbo boost=1.4|idle=750 inDur=190 exDur=190
mazda-323-gtr|Mazda|323 GTR|1992|c|i4|83 85 8.2 7200|185@6000|235@4500|1210 219|drive=awd air=turbo boost=0.7|idle=850 gears=5
mazda-mx-3-v6|Mazda|MX-3 1.8 V6|1992|c|v6|75 69.6 9.2 7200|133@6800|156@4500|1100 202|drive=fwd|idle=750 gears=5
mazda-6-2-5|Mazda|6 Skyactiv-G 2.5|2012|d|i4|89 100 14 6500|192@5700|256@3250|1380 223|drive=fwd|idle=700 vvt=25
subaru-impreza-wrx-sti|Subaru|Impreza WRX STI|2014|p|b4|99.5 79 8.2 7000|300@6000|407@4000|1534 255|drive=awd air=turbo boost=1.1|idle=800 priUneven=0.32
subaru-impreza-22b|Subaru|Impreza 22B STi|1998|c|b4|96.9 75 8 7500|280@6000|363@3200|1270 248|drive=awd air=turbo boost=0.9|idle=800 gears=5 priUneven=0.28
subaru-svx|Subaru|SVX|1991|p|b6|96.9 75 10 6500|230@5600|309@4400|1610 235|drive=awd box=auto|idle=680 gears=4
subaru-wrx-2022|Subaru|WRX 2.4|2022|p|b4|94 86 10.6 6100|275@5600|350@2000-5200|1500 230|drive=awd air=turbo boost=0.9|idle=750
subaru-outback-diesel|Subaru|Outback 2.0D|2008|d|b4|86 86 16.3 4700|150@3600|350@1800-2400|1530 200|drive=awd fuel=diesel air=turbo boost=1.4|idle=800
subaru-impreza-wrc|Subaru|Impreza WRC (1997)|1997|r|b4|92 75 8.5 7500|300@5500|470@4000|1230 220|drive=awd air=turbo boost=1.8 exhaust=open down=0.8 box=seq|idle=1500 cat=0
mitsubishi-lancer-evo-ix|Mitsubishi|Lancer Evolution IX|2005|p|i4|85 88 8.8 7500|280@6500|355@3500|1410 250|drive=awd air=turbo boost=1.2|idle=850
mitsubishi-lancer-evo-vi|Mitsubishi|Lancer Evo VI TME|1999|c|i4|85 88 8.8 7500|280@6500|373@2750|1360 241|drive=awd air=turbo boost=1.1|idle=850 gears=5
mitsubishi-3000gt-vr4|Mitsubishi|3000GT VR-4|1990|c|v6|91.1 76 8 7000|286@6000|407@3000|1740 250|drive=awd air=turbo boost=0.7|idle=750 gears=5
mitsubishi-lancer-evo-x|Mitsubishi|Lancer Evolution X|2007|p|i4|86 86 9 7000|295@6500|366@3500|1560 242|drive=awd air=turbo boost=1.2 box=dct|idle=850
mitsubishi-pajero-evo|Mitsubishi|Pajero Evolution|1997|p|v6|93 85.8 10 7000|280@6500|348@3000|1980 200|drive=awd box=auto|idle=750 gears=5 cda=1.05
mitsubishi-fto|Mitsubishi|FTO GPX|1994|p|v6|78.4 69 10 8200|200@7500|200@6000|1150 220|drive=fwd|idle=800 vvl=1 vvlRpm=5500 gears=5
hyundai-i20-n|Hyundai|i20 N|2021|p|i4|77 85.4 10 6800|204@5500|275@1750-4500|1190 230|drive=fwd air=turbo boost=1.2|idle=800
hyundai-i30-n|Hyundai|i30 N Performance|2021|p|i4|86 86 9.5 6800|280@5500|392@2100-4700|1429 250|drive=fwd air=turbo boost=1.4|idle=800
hyundai-i10-1-0|Hyundai|i10 1.0|2019|d|i3|71 84 11 6300|67@5500|96@3750|920 156|drive=fwd|idle=800 gears=5
hyundai-tucson-1-6-crdi|Hyundai|Tucson 1.6 CRDi|2018|d|i4|77 85.8 15.9 4800|136@4000|320@2000-2250|1500 180|drive=fwd fuel=diesel air=turbo boost=1.5 box=dct|idle=780 gears=7 cda=0.85
hyundai-genesis-coupe|Hyundai|Genesis Coupé 3.8 V6|2008|p|v6|96 87 10.4 6700|303@6300|361@4700|1550 240||idle=680 vvt=20
kia-picanto-1-0|Kia|Picanto 1.0|2017|d|i3|71 84 11 6300|67@5500|96@3750|860 161|drive=fwd|idle=800 gears=5
kia-stinger-gt|Kia|Stinger GT|2017|p|v6|92 83.8 10 6700|370@6000|510@1300-4500|1784 270|air=turbo boost=0.9|idle=700 gears=8
suzuki-swift-sport|Suzuki|Swift Sport 1.4|2018|p|i4|73 81.9 9.9 6200|140@5500|230@2500-3500|970 210|drive=fwd air=turbo boost=1|idle=750
suzuki-swift-1-2|Suzuki|Swift 1.2|2017|d|i4|73 74.2 12 6500|90@6000|120@4400|865 180|drive=fwd|idle=800 gears=5
suzuki-jimny|Suzuki|Jimny 1.5|2018|d|i4|74 85 10 6500|102@6000|130@4000|1135 145|drive=awd|idle=750 gears=5 cda=0.95 ca50=14 thrDia=34.2 headFlow=0.832 friction=1.536 inDur=211 exDur=211 runLen=420 lamFull=0.8
suzuki-cappuccino|Suzuki|Cappuccino|1991|c|i3|65 66 8.3 8500|64@6500|85@4000|700 140|air=turbo boost=0.7|idle=950 gears=5
suzuki-swift-sport-1-6|Suzuki|Swift Sport 1.6|2005|p|i4|78 83 11.1 7200|125@6800|148@4800|1030 200|drive=fwd|idle=800 vvt=20 gears=5
suzuki-samurai|Suzuki|Samurai 1.3|1984|c|i4|74 77 8.9 6300|69@6000|103@3500|880 130|drive=awd heads=2 exhaust=quiet|idle=850 cat=0 gears=5 cda=1.1 ca50=10 thrDia=23.3 headFlow=1.229 friction=1.867 inDur=238 exDur=238 runLen=420 lamFull=0.8
suzuki-escudo-pikes-peak|Suzuki|Escudo Pikes Peak|1996|r|v6|88 75 8 9000|995@8100|932@6500|900 330|drive=awd front=0.45 air=turbo boost=2.6 exhaust=open down=4 box=seq|idle=1700 cat=0
chevrolet-corvette-z06|Chevrolet|Corvette Z06 (C8)|2022|s|v8f|104.25 80 12.5 8600|679@8400|624@6300|1560 315|place=mid|idle=850 vvt=25 gears=8
chevrolet-corvette-stingray|Chevrolet|Corvette Stingray (C8)|2019|p|v8|103.25 92 11.5 6600|502@6450|637@5150|1530 296|place=mid heads=2|idle=650 gears=8
chevrolet-corvette-zr1-c6|Chevrolet|Corvette ZR1 (C6)|2008|s|v8|103.25 92 9.1 6600|647@6500|819@3800|1519 330|heads=2 air=super boost=0.72|idle=700
chevrolet-camaro-ss|Chevrolet|Camaro SS|2015|p|v8|103.25 92 11.5 6600|461@6000|617@4400|1670 270|heads=2|idle=600
chevrolet-camaro-z28-1969|Chevrolet|Camaro Z/28 (1969)|1969|c|v8|101.6 76.2 11 7000|294@5800|393@4200|1500 215|heads=2 style=0.45|idle=900 cat=0 gears=4
chevrolet-bel-air-1957|Chevrolet|Bel Air 283 (1957)|1957|c|v8|98.4 76.2 10.5 6500|287@6200|393@4400|1550 190|heads=2|idle=850 cat=0 gears=4 cda=0.95
chevrolet-corvette-427|Chevrolet|Corvette Sting Ray 427 (1967)|1967|c|v8|107.95 95.5 11 6500|441@5800|624@4000|1500 225|heads=2|idle=900 cat=0 gears=4
chevrolet-corvette-zr1-c4|Chevrolet|Corvette ZR-1 (C4)|1990|c|v8|99 93 11 7200|380@6000|502@4800|1570 280||idle=700
chevrolet-corvette-z06-c5|Chevrolet|Corvette Z06 (C5)|2002|p|v8|99 92 10.5 6600|411@6000|542@4800|1414 275|heads=2|idle=650
chevrolet-corvette-z06-c6|Chevrolet|Corvette Z06 (C6)|2006|s|v8|104.8 101.6 11 7000|512@6300|637@4800|1420 320|heads=2|idle=700
chevrolet-corvette-zr1-c8|Chevrolet|Corvette ZR1 (C8)|2025|s|v8f|104.25 80 9.8 8000|1079@7000|1123@6000|1665 375|place=mid air=turbo boost=1.4 box=dct down=1|idle=700 gears=8
chevrolet-chevelle-ss-454|Chevrolet|Chevelle SS 454|1970|c|v8|108 101.6 11.25 6000|456@5600|678@3600|1720 200|heads=2|idle=850 cat=0 gears=4
chevrolet-silverado-duramax|Chevrolet|Silverado 6.6 Duramax|2020|d|v8|103 99 16 3500|451@2800|1234@1600|3300 160|drive=awd fuel=diesel air=turbo boost=1.8 box=auto|idle=680 gears=8 cda=1.7
chevrolet-corvette-zr1-c7|Chevrolet|Corvette ZR1 (C7)|2018|s|v8|103.25 92 10 6600|766@6300|969@4400|1615 341|air=super boost=0.96 heads=2|idle=650 gears=7
dodge-challenger-hellcat|Dodge|Challenger SRT Hellcat|2015|p|v8|103.9 90.9 9.5 6200|717@6000|881@4000-4800|2018 320|air=super boost=0.8 heads=2|idle=750 gears=8 scKind=2
dodge-viper|Dodge|Viper SRT-10|2008|s|v10-90|103 100.6 10.2 6400|608@6100|760@5000|1565 325|heads=2|idle=750
dodge-charger-rt-1969|Dodge|Charger R/T 440 (1969)|1969|c|v8|109.7 95.25 10.1 5600|380@4600|651@3200|1750 210|heads=2|idle=750 cat=0 gears=4
dodge-challenger-426-hemi|Dodge|Challenger R/T 426 HEMI (1970)|1970|c|v8|108 95.25 10.25 6500|431@5000|664@4000|1750 225|heads=2|idle=850 cat=0 gears=4
dodge-viper-rt-10|Dodge|Viper RT/10|1992|c|v10-90|101.6 98.6 9.1 6000|406@4600|630@3600|1488 266|heads=2 style=0.25|idle=750
dodge-viper-acr|Dodge|Viper ACR|2016|s|v10-90|103 100.6 10.2 6500|654@6200|814@5000|1540 285|heads=2 down=2|idle=750
dodge-demon-170|Dodge|Challenger Demon 170|2023|p|v8|103.9 90.9 8.2 6600|1039@6500|1281@4200|1940 245|air=super boost=1.47 heads=2 box=auto fuel=e85 style=0.75 grip=1.4|idle=700 gears=8 ron=112 limiter=0 limHz=18 scKind=2
jaguar-f-type-r|Jaguar|F-Type R|2014|p|v8|92.5 93 9.5 6800|550@6500|680@2500-5500|1650 300|drive=awd air=super boost=0.8|idle=650 gears=8
jaguar-e-type|Jaguar|E-Type 4.2|1964|c|i6|92.07 106 9 5700|269@5400|384@4000|1250 241|heads=2|idle=700 cat=0 gears=4
jaguar-xj220|Jaguar|XJ220|1992|s|v6-90|94 84 8.3 7400|549@7200|644@4500|1470 341|place=mid air=turbo boost=1.2|idle=900 gears=5
jaguar-xk120|Jaguar|XK120|1948|c|i6|83 106 8 5700|162@5000|264@2500|1295 195|heads=2 style=0.25|idle=700 cat=0 gears=4
jaguar-d-type|Jaguar|D-Type|1954|r|i6|83 106 9 6100|250@5750|328@4000|864 260|exhaust=open heads=2 down=0|idle=1000 cat=0 gears=4
jaguar-mk2|Jaguar|Mk 2 3.8|1959|c|i6|87 106 8 5700|223@5500|325@3000|1500 200|heads=2|idle=700 cat=0 gears=4
jaguar-xjs-v12|Jaguar|XJ-S V12|1975|c|v12|90 70 9 6500|289@5500|398@3500|1750 240|heads=2 box=auto style=0.3|idle=750 cat=0 gears=4 ca50=8 thrDia=52.5 headFlow=1.112 friction=2.8 inDur=231 exDur=231 runLen=420 lamFull=0.8
jaguar-xkr|Jaguar|XKR 4.2|2006|p|v8|86 90.3 9.1 6500|416@6250|560@3500|1665 250|air=super boost=0.85 box=auto|idle=620 scKind=0
jaguar-xjr-9|Jaguar|XJR-9 (Le Mans)|1988|r|v12|94 84 12 7600|760@7200|828@5500|880 395|place=mid exhaust=open heads=2 down=3.6 style=0.85|idle=1300 itb=1 cat=0 gears=5
jaguar-xe-20d|Jaguar|XE 20d|2015|d|i4|83 92.4 15.5 4900|180@4000|430@1750-2500|1500 225|fuel=diesel air=turbo boost=1.8 box=auto|idle=750 gears=8
jeep-renegade-1-3|Jeep|Renegade 1.3 T4|2018|d|i4|70 86.5 10.5 6200|150@5250|270@1850-3500|1395 197|drive=fwd air=turbo boost=1.4|idle=750
jeep-willys-mb|Jeep|Willys MB|1941|c|i4|79.4 111.1 6.5 4300|61@4000|142@2000|1113 105|drive=awd heads=2 exhaust=quiet|idle=650 cat=0 gears=4 cda=1.25 thrDia=23.2 ca50=8 headFlow=0.841 friction=1.808 inDur=235 exDur=235 runLen=420 lamFull=0.8
jeep-cherokee-xj|Jeep|Cherokee 4.0 (XJ)|1991|d|i6|98.4 87.4 8.8 5300|193@4750|305@4000|1500 180|drive=awd heads=2 box=auto style=0.25|idle=650 gears=4 cda=1
jeep-wrangler-rubicon|Jeep|Wrangler Rubicon 3.6|2018|d|v6|96 83 11.3 6600|288@6400|353@4800|1950 177|drive=awd box=auto|idle=650 vvt=20 gears=8 cda=1.35
mini-cooper-s|Mini|Cooper S (F56)|2014|p|i4|82 94.6 11 6500|192@5000|280@1350-4600|1160 235|drive=fwd air=turbo boost=0.9|idle=750
volvo-850-r|Volvo|850 R|1996|c|i5|81 90 8.5 6200|250@5400|350@2400-5000|1490 250|drive=fwd air=turbo boost=1|idle=800 gears=5
volvo-xc60-d4|Volvo|XC60 D4|2017|d|i4|82 93.2 15.8 5000|190@4250|400@1750-2500|1750 205|drive=fwd fuel=diesel air=turbo boost=1.8|idle=750 gears=8 cda=0.8
volvo-p1800|Volvo|P1800 S|1963|c|i4|84.14 80 10 6200|96@5600|146@3500|1130 170|heads=2|idle=800 cat=0 gears=4 ca50=16 thrDia=28.9 headFlow=1.071 friction=1.914 inDur=234 exDur=234 runLen=420 lamFull=0.8
volvo-240-turbo|Volvo|240 Turbo|1981|c|i4|92 80 7.5 6200|155@5500|240@3750|1310 195|air=turbo boost=0.7 heads=2|idle=850 cat=0 gears=5 bov=0
volvo-s60-r|Volvo|S60 R|2003|p|i5|83 93.2 8.5 6700|300@5500|400@1950-5250|1600 250|drive=awd air=turbo boost=1.05|idle=750
volvo-v70-d5|Volvo|V70 D5|2001|d|i5|81 93.2 18 4800|163@4000|340@1750-3000|1570 210|drive=fwd fuel=diesel air=turbo boost=1.2|idle=720 gears=5
koenigsegg-jesko|Koenigsegg|Jesko|2019|s|v8f|92 95.25 8.6 8500|1280@7800|1500@5100|1420 480|place=mid air=turbo boost=1.8 down=2.8|idle=950 gears=8
koenigsegg-agera-rs|Koenigsegg|Agera RS|2015|s|v8|92 95.25 9 8250|1160@7800|1280@4100|1395 447|place=mid air=turbo boost=1.4 box=dct down=1.2|idle=950 gears=7
koenigsegg-gemera|Koenigsegg|Gemera (3 cylinders)|2020|s|i3|95 93.5 9.5 8500|600@7500|600@2000-7000|1850 400|place=mid drive=awd air=turbo boost=2 box=dct|idle=950
lotus-elise|Lotus|Elise S1|1996|p|i4|80 89.3 10.5 7000|120@5500|165@3000|725 200|place=mid|idle=900 gears=5
lotus-emira-v6|Lotus|Emira V6|2022|p|v6|94 83 10.8 7000|405@6800|420@2700-6700|1405 290|place=mid air=super boost=0.5|idle=800
lotus-72-dfv|Lotus|72 Cosworth (Formula 1)|1970|r|v8f|85.7 64.9 11 10800|440@10000|360@8000|540 300|place=mid exhaust=open down=1.4|idle=2000 itb=1 cat=0 gears=5
lotus-elan|Lotus|Elan S1|1962|c|i4|82.6 72.75 9.5 6700|106@5500|147@4000|640 185|heads=2|idle=950 cat=0 gears=4
lotus-esprit-turbo|Lotus|Esprit Turbo|1980|c|i4|95.3 76.2 7.5 7200|213@6000|271@4250|1148 245|place=mid air=turbo boost=0.55|idle=950 cat=0 gears=5
lotus-elise-111r|Lotus|Elise 111R|2004|p|i4|82 85 11.5 8500|192@7800|181@6800|860 241|place=mid|idle=850 vvl=1 vvlRpm=6200
lotus-exige-cup-430|Lotus|Exige Cup 430|2017|p|v6|94 83 10.8 7200|430@7000|440@4500|1093 290|place=mid air=super boost=0.6 down=0.7|idle=780
alpine-a110|Alpine|A110|2017|p|i4|79.7 90.1 8.9 7000|252@6000|320@2000-5000|1103 250|place=mid air=turbo boost=1.1|idle=800 gears=7
alpine-a110-1600s|Alpine|A110 1600 S (1970)|1970|c|i4|77 84 10.25 6800|125@6200|144@5000|715 215|place=rear heads=2|idle=950 cat=0 gears=5
cupra-formentor-vz|Cupra|Formentor VZ|2020|p|i4|82.5 92.8 9.3 6800|310@5500|400@2000-5450|1569 250|drive=awd air=turbo boost=1.3|idle=750 gears=7
skoda-octavia-rs|Škoda|Octavia RS|2020|p|i4|82.5 92.8 9.6 6700|245@5250|370@1600-4300|1445 250|drive=fwd air=turbo boost=1.1|idle=720 gears=7
skoda-octavia-2-0-tdi|Škoda|Octavia 2.0 TDI|2020|d|i4|81 95.5 16 5000|150@3500|340@1700-3000|1465 225|drive=fwd fuel=diesel air=turbo boost=1.3|idle=750 gears=7
skoda-kodiaq-rs|Škoda|Kodiaq RS 2.0 BiTDI|2018|p|i4|81 95.5 15.5 5100|240@4000|500@1750-2500|1880 220|drive=awd fuel=diesel air=turbo boost=2 box=dct|idle=780 gears=7 cda=0.9
shelby-cobra-427|Shelby|Cobra 427|1965|c|v8|107.7 96 10.5 6500|425@6000|650@3700|1068 265|heads=2|idle=850 cat=0 gears=4
nascar-cup-v8|NASCAR|Cup V8 5.9|2010|r|v8|106.3 82.6 12 9500|760@9000|690@7500|1540 320|heads=2 exhaust=open down=0.9|idle=1300 cat=0 gears=4 inLift=20 exLift=19 dIn=55
cadillac-ct5-v-blackwing|Cadillac|CT5-V Blackwing|2021|p|v8|103.25 92 10 6600|677@6500|893@3600|1870 320|heads=2 air=super boost=0.65|idle=600
cadillac-eldorado-1959|Cadillac|Eldorado Biarritz (1959)|1959|c|v8|101.6 98.4 10.5 5000|350@4800|590@3400|2300 190|heads=2 box=auto exhaust=quiet|idle=600 cat=0 gears=4 cda=1.05
cadillac-escalade|Cadillac|Escalade 6.2|2021|d|v8|103.25 92 11.5 6000|426@5600|624@4100|2600 200|drive=awd heads=2 box=auto|idle=550 vvt=20 gears=8 cda=1.2
land-rover-defender-td5|Land Rover|Defender Td5|1998|d|i5|84.45 88.95 19.5 4800|122@4200|300@1950|1900 135|drive=awd heads=2 fuel=diesel air=turbo boost=1.1|idle=760 gears=5 cda=1.4
range-rover-sport-svr|Land Rover|Range Rover Sport SVR|2017|p|v8|92.5 93 9.5 6800|575@6500|700@3500-5000|2310 283|drive=awd air=super boost=0.6|idle=600 gears=8 cda=1.05
range-rover-classic|Land Rover|Range Rover V8 (1970)|1970|c|v8|88.9 71.1 8.5 5300|132@5000|251@2500|1760 152|drive=awd heads=2 exhaust=quiet|idle=650 cat=0 gears=4 cda=1.3 ca50=14 thrDia=27.1 headFlow=0.626 friction=1.088 inDur=239 exDur=239 runLen=420 lamFull=0.8
land-rover-defender-110-p400|Land Rover|Defender 110 P400|2020|d|i6|83 92.3 10.5 6600|400@5500|550@2000-5000|2286 209|drive=awd air=turbo boost=1.2 box=auto|idle=680 gears=8 cda=1.3
land-rover-discovery-tdv6|Land Rover|Discovery 3 TDV6|2004|d|v6|81 88 17.3 4700|190@4000|440@1900|2500 180|drive=awd fuel=diesel air=turbo boost=1.4 box=auto|idle=720 cda=1.35
mini-cooper-s-1965|Mini|Cooper S 1275 (1965)|1965|c|i4|70.6 81.3 9.75 6800|76@5800|107@3000|650 155|drive=fwd heads=2 style=0.5|idle=1000 cat=0 gears=4
mini-john-cooper-works|Mini|John Cooper Works|2019|p|i4|82 94.6 10.2 6700|231@5600|320@1450-4800|1285 246|drive=fwd air=turbo boost=0.8|idle=750 gears=8
mini-cooper-s-r53|Mini|Cooper S (R53)|2002|p|i4|77 85.8 8.3 7000|163@6000|210@4000|1140 218|drive=fwd air=super boost=0.6|idle=800 scKind=0
bentley-continental-gt|Bentley|Continental GT W12|2018|p|w12|84 89.5 10.5 6300|635@6000|900@1350-4500|2244 333|drive=awd air=turbo boost=1|idle=600 gears=8
bentley-mulsanne-speed|Bentley|Mulsanne Speed|2014|d|v8|104.1 99.1 8.9 4700|537@4200|1100@1750|2610 305|air=turbo boost=1 heads=2 box=auto|idle=520 gears=8 cda=0.85
rolls-royce-phantom|Rolls-Royce|Phantom|2017|d|v12|92 84.6 10 5800|571@5000|900@1700-4000|2560 250|air=turbo boost=0.8|idle=550 gears=8 cda=0.9
saab-900-turbo|Saab|900 Turbo 16|1984|c|i4|90 78 9 6200|175@5300|273@3000|1280 210|drive=fwd air=turbo boost=0.8|idle=850 cat=0 gears=5
saab-9-3-viggen|Saab|9-3 Viggen|1999|p|i4|90 90 9.3 6200|230@5500|350@2500|1350 250|drive=fwd air=turbo boost=1.1|idle=850 gears=5
smart-fortwo|Smart|fortwo 1.0|2007|d|i3|72 81.8 11.4 6500|71@5800|92@4500|750 145|place=rear|idle=850 gears=5
smart-fortwo-cdi|Smart|fortwo cdi 0.8|2000|d|i3|65.5 79 18.5 4800|41@4200|100@1800-2800|730 135|place=rear fuel=diesel air=turbo boost=0.9 heads=2 box=amt|idle=900
smart-roadster|Smart|Roadster 0.7|2003|p|i3|66.5 67 9 6000|82@5250|110@2250-4500|790 175|place=rear air=turbo boost=1 heads=2 box=amt|idle=900
cooper-climax|Cooper|T51 Climax (Formula 1)|1959|r|i4|94 89.9 11.9 7000|240@6750|288@5000|460 270|place=mid heads=2 exhaust=open down=0|idle=1300 itb=1 cat=0 gears=4
autobianchi-a112-abarth|Autobianchi|A112 Abarth 70 HP|1975|c|i4|67.2 74 10.4 7000|70@6600|85@4200|700 160|drive=fwd heads=2|idle=950 cat=0 gears=4
de-tomaso-pantera|De Tomaso|Pantera|1971|c|v8|101.6 88.9 11 6000|330@5400|441@3400|1418 250|place=mid heads=2 style=0.3|idle=800 cat=0 gears=5 ca50=8 thrDia=95 headFlow=0.896 friction=2.8 inDur=262 exDur=262 runLen=250 lamFull=0.8 inLift=13.5 exLift=13 dIn=54 dEx=43
dallara-stradale|Dallara|Stradale|2017|s|i4|87.5 94 9.5 6500|400@6200|500@3000-5000|855 280|place=mid air=turbo boost=1.7 down=1.5|idle=900
ruf-ctr-yellowbird|RUF|CTR "Yellowbird"|1987|c|b6|98 74.4 7.5 7000|469@5950|553@5100|1150 342|place=rear air=turbo boost=1.1 heads=2|idle=950 cat=0 gears=5
brabham-bt52|Brabham|BT52 BMW (Formula 1)|1983|r|i4|89.2 60 7.5 11300|640@11000|450@8500|540 320|place=mid air=turbo boost=1.9 exhaust=open down=2 grip=1.6|idle=2500 cat=0 gears=5 bov=0
sauber-mercedes-c9|Sauber-Mercedes|C9 (Le Mans)|1989|r|v8|96.5 85 8.5 7300|730@7000|810@3500|905 400|place=mid air=turbo boost=0.9 exhaust=open down=3.4|idle=1200 cat=0 gears=5
pontiac-gto-1969|Pontiac|GTO "The Judge" (1969)|1969|c|v8|104.7 95.25 10.75 5600|371@5100|603@3600|1590 200|heads=2|idle=800 cat=0 gears=4
pontiac-firebird-trans-am|Pontiac|Firebird Trans Am 6.6 (1977)|1977|c|v8|104.7 95.25 8 5000|203@3600|441@2400|1650 190|heads=2|idle=700 cat=0 gears=4 ca50=8 thrDia=34.7 headFlow=0.775 friction=1.365 inDur=247 exDur=247 runLen=420 lamFull=0.8
buick-gnx|Buick|Regal GNX|1987|c|v6-90|96.5 86.4 8 5500|280@4400|488@2400-3000|1605 200|air=turbo boost=1 heads=2 box=auto|idle=750 gears=4 bov=0
gmc-syclone|GMC|Syclone|1991|c|v6-90|101.6 88.4 8.35 5200|284@4400|475@3600|1600 203|drive=awd air=turbo boost=1 heads=2 box=auto|idle=700 gears=4 bov=0
hummer-h1|Hummer|H1 6.5 Turbo Diesel|1995|d|v8|103 97 21.5 3700|198@3400|583@1800|3300 134|drive=awd fuel=diesel air=turbo boost=0.5 heads=2 box=auto|idle=650 gears=4 cda=2 lamFull=1.7
chrysler-300c-srt8|Chrysler|300C SRT-8|2005|p|v8|103 90.9 10.3 6400|431@6000|569@4800|1900 270|heads=2 box=auto|idle=600 gears=5
ram-2500-cummins|RAM|2500 Cummins 6.7|2019|d|i6|107 124 16.2 3300|375@2800|1152@1800|3300 160|drive=awd fuel=diesel air=turbo boost=1.8 box=auto|idle=700 cda=1.8
plymouth-superbird|Plymouth|Road Runner Superbird 440|1970|c|v8|109.7 95.25 10.5 5700|395@4700|664@3200|1740 240|heads=2|idle=800 cat=0 gears=4
gma-t50|GMA|T.50|2022|s|v12-65|81.5 63.8 14 12100|663@11500|467@9000|986 364|front=0.42 down=0.8|idle=1100 itb=1 vvt=25
caterham-seven-620r|Caterham|Seven 620R|2013|p|i4|87.5 83.1 10 8000|315@7700|297@7350|610 250|air=super boost=0.5 box=seq|idle=950 scKind=4
ariel-atom-500-v8|Ariel|Atom 500 V8|2010|s|v8f|81 73 11.5 10600|507@10600|385@7750|550 270|place=mid box=seq|idle=1200 itb=1 cat=0
bac-mono|BAC|Mono 2.5|2016|p|i4|89 100 12 8000|309@7800|308@6000|580 273|place=mid box=seq down=0.4 style=0.9|idle=1000 itb=1
tvr-sagaris|TVR|Sagaris|2005|s|i6|96 92 11.8 7500|412@7000|473@5000|1078 298||idle=900 itb=1 gears=5
tvr-chimaera|TVR|Chimaera 4.0|1993|c|v8|94 71 10.5 6200|243@5250|366@4000|1060 250|heads=2|idle=800 gears=5
tvr-cerbera|TVR|Cerbera 4.5|1996|s|v8f|91 86 11 7400|426@6750|515@5500|1100 298|heads=2|idle=950 itb=1 gears=5
morgan-3-wheeler|Morgan|3 Wheeler|2012|p|v2|111.1 102.3 9.5 6000|82@5250|140@3250|525 185|heads=2 down=0|idle=900 gears=5
triumph-tr6|Triumph|TR6|1969|c|i6|74.7 95 9.5 6000|152@5500|222@3500|1120 190|heads=2|idle=800 cat=0 gears=4
triumph-spitfire|Triumph|Spitfire 1500|1974|c|i4|73.7 87.5 9 6200|72@5500|111@3000|790 160|heads=2 style=0.25|idle=850 cat=0 gears=4 ca50=24 thrDia=30.8 headFlow=0.813 friction=1.736 inDur=246 exDur=246 runLen=420 lamFull=0.8
mg-mgb|MG|MGB|1962|c|i4|80.26 88.9 8.8 6000|96@5400|149@3000|920 165|heads=2|idle=800 cat=0 gears=4 ca50=11 thrDia=41.1 headFlow=0.885 friction=1.804 inDur=243 exDur=243 runLen=420 lamFull=0.8
mg-metro-6r4|MG|Metro 6R4 (Rally)|1985|r|v6-90|92 75 12 9500|416@9000|366@6500|1040 230|place=mid drive=awd exhaust=open down=1.4|idle=1500 itb=1 cat=0 gears=5
austin-healey-3000|Austin-Healey|3000 Mk III|1963|c|i6|83.4 88.9 9 5700|150@5250|224@3500|1180 195|heads=2 style=0.25|idle=800 cat=0 gears=4
reliant-robin|Reliant|Robin 850|1975|c|i4|62.5 69 9.5 6000|41@5500|63@3500|436 137|heads=2 exhaust=quiet|idle=850 cat=0 gears=4 ca50=24 thrDia=16 headFlow=1.207 friction=0.999 inDur=235 exDur=235 runLen=420 lamFull=0.8
volvo-fh16-750|Volvo Trucks|FH16 750|2012|d|i6|144 165 16 2100|750@1750|3550@950-1400|9000 100|fuel=diesel air=turbo boost=2.8 box=auto|idle=600 gears=8 cda=5.5
daihatsu-charade-gtti|Daihatsu|Charade GTti|1987|c|i3|76 73 7.8 7500|101@6500|130@3500|810 185|drive=fwd air=turbo boost=0.75|idle=900 gears=5
daihatsu-copen|Daihatsu|Copen 0.66|2002|p|i4|61 56.4 8.5 8000|68@6000|100@4000|850 170|drive=fwd air=turbo boost=0.9|idle=900 gears=5
daewoo-matiz|Daewoo|Matiz 0.8|1998|d|i3|68.5 72 9.3 6300|52@5900|69@4600|778 144|drive=fwd heads=2|idle=900 gears=5
lada-niva|Lada|Niva 1.7|1995|d|i4|82 80 9.3 5600|83@5000|129@4000|1285 142|drive=awd heads=2 style=0.2|idle=800 gears=5 cda=1.1 ca50=10 thrDia=24.7 headFlow=0.868 friction=1.749 inDur=229 exDur=229 runLen=420 lamFull=0.8
lada-2107|Lada|2107|1982|c|i4|76 80 8.5 6000|75@5600|116@3400|1030 150|heads=2 exhaust=quiet|idle=850 cat=0 gears=4
tata-nano|Tata|Nano|2009|d|i2-360|73.5 73.5 9.5 5700|38@5500|51@4000|600 105|place=rear heads=2|idle=950 gears=4
williams-fw14b|Williams|FW14B Renault (Formula 1)|1992|r|v10-68|93 51.5 12.5 14300|760@14000|392@11500|580 325|place=mid exhaust=open down=4 box=seq|idle=3000 itb=1 cat=0
red-bull-rb9|Red Bull|RB9 Renault (Formula 1)|2013|r|v8f|98 39.75 13 18000|750@17800|308@15500|642 325|place=mid exhaust=open down=5.5 box=seq|idle=4000 itb=1 cat=0 gears=7
matra-ms670|Matra|MS670 (Le Mans)|1972|r|v12|79.7 50 11 11500|450@10500|322@8300|750 320|place=mid exhaust=open down=1.2|idle=1900 itb=1 cat=0 gears=5
brm-v16|BRM|Type 15 V16 (Formula 1)|1950|r|v16-135|49.53 48.26 7.5 12000|430@11000|292@9500|800 300|air=super boost=1.9 exhaust=open heads=2 down=0|idle=2500 cat=0 gears=5 scKind=4
hennessey-venom-f5|Hennessey|Venom F5|2021|s|v8|104.8 95.25 9.3 8200|1842@8000|1617@5000|1360 480|place=mid air=turbo boost=2.1 heads=2 box=amt down=0.8 fuel=e85 style=1|idle=950 gears=7 ron=110
delorean-dmc-12|DeLorean|DMC-12|1981|c|v6-90u|91 73 8.8 6500|132@5500|207@2750|1230 200|place=rear heads=2 style=0.2|idle=800 gears=5 ca50=13 thrDia=33.8 headFlow=0.779 friction=2.39 inDur=245 exDur=245 runLen=420 lamFull=0.8
ktm-x-bow-r|KTM|X-Bow R|2011|p|i4|82.5 92.8 9.8 7000|300@6300|400@3300|790 231|place=mid air=turbo boost=1.2 down=0.6|idle=850
scania-770-s|Scania|770 S|2020|d|v8|130 154 17 2100|770@1800|3700@1000-1450|9000 100|fuel=diesel air=turbo boost=2.8 box=auto|idle=550 gears=8 cda=5.5
ducati-panigale-v4|Ducati|Panigale V4|2020|b|v4|81 53.5 14 14500|214@13000|124@10000|198 300|place=mid bike=1 box=seq |idle=1400 itb=1
ducati-916|Ducati|916|1994|b|l2|94 66 11 9800|109@9000|88@7000|198 260|place=mid bike=1 box=seq |idle=1200 cat=0 itb=1
aprilia-rsv4-rr|Aprilia|RSV4 RR|2015|b|v4-65|78 52.3 13.6 13600|201@13000|115@10500|204 300|place=mid bike=1 box=seq |idle=1400 itb=1
bmw-s-1000-rr|BMW|S 1000 RR|2020|b|i4|80 49.7 13.3 14600|207@13500|113@10500|197 300|place=mid bike=1 box=seq |idle=1250 itb=1
bmw-r-1250-gs|BMW|R 1250 GS|2019|b|b2|102.5 76 12.5 9000|136@7750|143@6250|249 220|place=mid bike=1 box=seq |idle=1050 itb=1 vvt=20
yamaha-yzf-r1|Yamaha|YZF-R1|2020|b|i4x|79 50.9 13 14500|200@13500|112@11500|199 299|place=mid bike=1 box=seq |idle=1250 itb=1
yamaha-mt-07|Yamaha|MT-07|2021|b|i2|80 68.6 11.5 10000|73@8750|67@6500|184 205|place=mid bike=1 box=seq |idle=1300 itb=1
yamaha-mt-09|Yamaha|MT-09|2021|b|i3|78 62.1 11.5 11200|119@10000|93@7000|189 225|place=mid bike=1 box=seq |idle=1250 itb=1
kawasaki-ninja-h2|Kawasaki|Ninja H2|2015|b|i4|76 55 8.5 14000|200@11000|134@10500|238 300|place=mid bike=1 box=seq air=super boost=0.9|idle=1200 scKind=4 itb=1 bov=0
kawasaki-z900|Kawasaki|Z900|2020|b|i4|73.4 56 11.8 11000|125@9500|99@7700|212 240|place=mid bike=1 box=seq |idle=1150 itb=1
suzuki-hayabusa|Suzuki|Hayabusa|2021|b|i4|81 65 12.5 11000|190@9700|150@7000|264 299|place=mid bike=1 box=seq |idle=1150 itb=1
honda-cbr-600-rr|Honda|CBR600RR|2007|b|i4|67 42.5 12.2 15000|120@13500|66@11250|186 260|place=mid bike=1 box=seq |idle=1350 itb=1
honda-cb-750-four|Honda|CB750 Four|1969|b|i4|61 63 9 8600|67@8000|60@7000|218 200|place=mid bike=1 box=seq heads=2|idle=1050 cat=0
honda-gold-wing|Honda|Gold Wing|2018|b|b6|73 73 10.5 6500|126@5500|170@4500|365 180|place=mid bike=1 box=seq style=0.3|idle=750
triumph-street-triple-rs|Triumph|Street Triple 765 RS|2023|b|i3|78 53.4 13.25 12650|130@12000|80@9500|188 240|place=mid bike=1 box=seq |idle=1200 itb=1
triumph-bonneville-t120|Triumph|Bonneville T120|2016|b|i2|97.6 80 10 7000|80@6550|105@3500|224 190|place=mid bike=1 box=seq style=0.25|idle=950
ktm-1290-super-duke-r|KTM|1290 Super Duke R|2020|b|v2-75|108 71 13.5 10300|180@9500|140@8000|200 270|place=mid bike=1 box=seq |idle=1350 itb=1
ktm-690-duke|KTM|690 Duke|2016|b|i1|105 80 12.7 9500|73@8000|74@6500|149 200|place=mid bike=1 box=seq |idle=1500 itb=1
harley-davidson-fat-bob-114|Harley-Davidson|Fat Bob 114|2018|b|v2|102 114.3 10.5 5600|94@5020|155@3500|306 180|place=mid bike=1 box=seq exhaust=open style=0.15|idle=850
royal-enfield-classic-350|Royal Enfield|Classic 350|2021|b|i1|72 85.8 9.5 6600|20@6100|27@4000|195 120|place=mid bike=1 box=seq heads=2 style=0.15|idle=1050
vespa-gts-300|Vespa|GTS 300|2019|b|i1|75 63 10.5 9200|24@8250|26@5250|158 120|place=mid bike=1 box=seq cvt=1 style=0.3|idle=1600
ducati-desmosedici-gp3|Ducati|Desmosedici GP3|2003|m|v4-even|86 42.56 14 16800|230@16200|110@13000|146 332|place=mid exhaust=open box=seq bike=1 down=0.05|idle=3200 itb=1 cat=0 inertia=0.013 exMode=2 pipeGap=0.3
ducati-desmosedici-gp4|Ducati|Desmosedici GP4 (Twin Pulse)|2004|m|v4-twin|86 42.56 14 16800|237@16000|115@12500|146 340|place=mid exhaust=open box=seq bike=1 down=0.05|idle=3200 itb=1 cat=0 inertia=0.013 exMode=2 pipeGap=0.3 edge=0.6
ducati-desmosedici-gp7|Ducati|Desmosedici GP7 (800)|2007|m|v4-even|86 34.4 14 19500|222@18800|87@15500|148 337|place=mid exhaust=open box=seq bike=1 down=0.05|idle=3400 itb=1 cat=0 inertia=0.011 exMode=2 pipeGap=0.3
ducati-desmosedici-gp25|Ducati|Desmosedici GP25|2025|m|v4|81 48.4 14.5 18700|295@18000|123@15000|157 365|place=mid exhaust=open box=seq bike=1 down=0.3|idle=3000 itb=1 cat=0 inertia=0.011 exMode=2 pipeGap=0.3
honda-rc211v-2002|Honda|RC211V (V5, 2002)|2002|m|v5|73 47.3 14 15800|239@15000|117@11500|145 324|place=mid exhaust=open box=seq bike=1 down=0.04|idle=3200 itb=1 cat=0 inertia=0.013 exMode=2 pipeGap=0.3
honda-rc211v-2006|Honda|RC211V (V5, 2006)|2006|m|v5|75 44.8 14 17500|259@17000|116@14000|148 334|place=mid exhaust=open box=seq bike=1 down=0.05|idle=3200 itb=1 cat=0 inertia=0.013 exMode=2 pipeGap=0.3
honda-rc212v|Honda|RC212V (800)|2008|m|v4-78|80 39.77 14 18800|232@18000|95@15000|148 340|place=mid exhaust=open box=seq bike=1 down=0.05|idle=3400 itb=1 cat=0 inertia=0.011 exMode=2 pipeGap=0.3
honda-rc213v-2013|Honda|RC213V (2013)|2013|m|v4-even|81 48.5 14 17800|255@17000|112@13800|160 345|place=mid exhaust=open box=seq bike=1 down=0.06|idle=3000 itb=1 cat=0 inertia=0.011 exMode=2 pipeGap=0.3
honda-rc213v-2019|Honda|RC213V (2019)|2019|m|v4-bang|81 48.5 14.3 18300|280@17600|122@14500|157 356|place=mid exhaust=open box=seq bike=1 down=0.2|idle=3000 itb=1 cat=0 inertia=0.011 exMode=2 pipeGap=0.3
yamaha-yzr-m1-2004|Yamaha|YZR-M1 (2004)|2004|m|i4x|79 50.4 14 16200|240@15500|117@12200|148 330|place=mid exhaust=open box=seq bike=1 down=0.05|idle=3200 itb=1 cat=0 inertia=0.013
yamaha-yzr-m1-2021|Yamaha|YZR-M1 (2021)|2021|m|i4x|81 48.4 14.3 18000|268@17300|119@14000|157 350|place=mid exhaust=open box=seq bike=1 down=0.22|idle=3000 itb=1 cat=0 inertia=0.011
yamaha-yzr-m1-v4|Yamaha|YZR-M1 V4|2026|m|v4|81 48.4 14.5 18500|285@17900|121@14800|157 358|place=mid exhaust=open box=seq bike=1 down=0.3|idle=3000 itb=1 cat=0 inertia=0.011 exMode=2 pipeGap=0.3
suzuki-gsx-rr|Suzuki|GSX-RR|2020|m|i4x|81 48.4 14.3 18000|264@17300|117@14000|157 354|place=mid exhaust=open box=seq bike=1 down=0.2|idle=3000 itb=1 cat=0 inertia=0.011
kawasaki-ninja-zx-rr|Kawasaki|Ninja ZX-RR|2004|m|i4|79 50.4 14 16200|243@15500|118@12200|145 336|place=mid exhaust=open box=seq bike=1 down=0.05|idle=3200 itb=1 cat=0 inertia=0.013
aprilia-rs-cube|Aprilia|RS Cube|2002|m|i3|93 48.49 14 15800|223@15000|114@12000|135 324|place=mid exhaust=open box=seq bike=1 down=0.04|idle=3200 itb=1 cat=0 inertia=0.013
aprilia-rs-gp|Aprilia|RS-GP|2026|m|v4|81 48.4 14.5 18700|293@18000|122@15000|157 368|place=mid exhaust=open box=seq bike=1 down=0.32|idle=3000 itb=1 cat=0 inertia=0.011 exMode=2 pipeGap=0.3
aprilia-rs-gp-850|Aprilia|RS-GP (850, 2027)|2027|m|v4|75 48.1 14.5 18700|245@18000|103@14800|153 348|place=mid exhaust=open box=seq bike=1 down=0.2|idle=3000 itb=1 cat=0 inertia=0.011 exMode=2 pipeGap=0.3
ktm-rc16-2017|KTM|RC16 (2017)|2017|m|v4-86e|81 48.4 14.3 18700|268@18000|110@14500|157 345|place=mid exhaust=open box=seq bike=1 down=0.15|idle=3000 itb=1 cat=0 inertia=0.011 exMode=2 pipeGap=0.3
ktm-rc16|KTM|RC16|2024|m|v4-86|81 48.4 14.5 18700|290@18000|121@15000|157 366|place=mid exhaust=open box=seq bike=1 down=0.3|idle=3000 itb=1 cat=0 inertia=0.011 exMode=2 pipeGap=0.3
`;

// Figures compared with public sources in December 2026. The others were written from memory and may hold mistakes: corrections are welcome.
export const CHECKED = new Set(`ferrari-812-superfast ferrari-12cilindri ferrari-296-gtb ferrari-f2004 ferrari-enzo ferrari-laferrari lamborghini-temerario mclaren-artura mclaren-mp4-4 koenigsegg-jesko toyota-gr86 lamborghini-aventador-svj lamborghini-huracan-evo porsche-911-gt3-rs mclaren-720s maserati-mc20 lexus-lfa
mercedes-amg-gt-r bmw-m3-e92 bmw-m5-e60 audi-r8-v10 chevrolet-corvette-z06 abarth-595 alfa-romeo-147-gta fiat-panda-1-2 volkswagen-golf-1-5-tsi skoda-fabia-1-0-mpi toyota-yaris-hybrid
ferrari-monza-sp2 ferrari-812-competizione ferrari-daytona-sp3 ferrari-f80 bugatti-tourbillon aston-martin-valkyrie bmw-m3-gtr suzuki-escudo-pikes-peak sauber-mercedes-c9 jaguar-xjr-9 gma-t50 bac-mono chevrolet-corvette-zr1-c8 mg-metro-6r4 volvo-fh16-750 koenigsegg-gemera peugeot-205-t16-evo-2 mercedes-w196 honda-rc211v-2002 honda-rc211v-2006`.split(/\s+/));

// how each one changes gear, for the cars that do not say it with box= in the table; whoever is not here either has a lever. Milliseconds from letting go to pulling again, twin clutches the quickest
const list = s => new Set(s.split(/\s+/)), BOX = {
  dct: list(`ferrari-458-italia ferrari-488-gtb ferrari-laferrari ferrari-812-superfast ferrari-f8-tributo ferrari-296-gtb ferrari-roma ferrari-f12-berlinetta ferrari-purosangue ferrari-12cilindri lamborghini-huracan-evo lamborghini-revuelto
lamborghini-temerario porsche-911-gt3-rs porsche-911-turbo-s porsche-911-carrera-s porsche-918-spyder porsche-718-cayman mclaren-720s mclaren-p1 mclaren-570s mclaren-senna mclaren-artura bugatti-chiron bugatti-veyron
koenigsegg-jesko maserati-mc20 mercedes-amg-gt-r mercedes-sls-amg mercedes-a-200 mercedes-amg-a-45-s bmw-m3-e92 bmw-118i audi-r8-v10 audi-rs-3 audi-s3 volkswagen-golf-gti volkswagen-golf-r volkswagen-polo-gti
volkswagen-golf-1-5-tsi cupra-formentor-vz skoda-octavia-rs skoda-octavia-2-0-tdi alfa-romeo-4c alfa-romeo-giulietta-quadrifoglio alpine-a110 renault-megane-rs-trophy nissan-gt-r honda-nsx-2016 chevrolet-corvette-z06
chevrolet-corvette-stingray ford-gt-2017 bentley-continental-gt`),
  auto: list(`aston-martin-db9 aston-martin-vantage lamborghini-urus porsche-cayenne-turbo mercedes-c-220-d mercedes-c-63-amg mercedes-g-63 mercedes-slr-mclaren mercedes-s-65-amg bmw-m3-g80 bmw-330i bmw-320d bmw-m5-f90 bmw-m2-g87 bmw-m140i
bmw-118d bmw-x5-30d bmw-i8 audi-rs-6 audi-a6-50-tdi alfa-romeo-giulia-quadrifoglio alfa-romeo-giulia-2-0 maserati-ghibli-s toyota-gr-supra kia-stinger-gt dodge-challenger-hellcat jaguar-f-type-r range-rover-sport-svr
rolls-royce-phantom lexus-is-f lexus-lc-500 ford-f-150-raptor cadillac-ct5-v-blackwing volvo-xc60-d4 mini-john-cooper-works peugeot-3008-bluehdi-130 chevrolet-camaro-ss`),
  amt: list(`ferrari-enzo ferrari-f430 ferrari-599-gtb lamborghini-aventador-svj lamborghini-murcielago-lp640 lamborghini-gallardo-lp560 pagani-huayra lexus-lfa maserati-granturismo-s alfa-romeo-8c-competizione bmw-m5-e60 smart-fortwo`),
  seq: list(`ferrari-f2004 alfa-romeo-155-v6-ti`),
};
const boxOf = (id, o) => o.box || Object.keys(BOX).find(k => BOX[k].has(id)) || 'manual';
const shiftOf = (box, id, cls, year) => box === 'dct' ? (cls === 's' ? 150 : cls === 'p' ? 180 : 240) : box === 'seq' ? (cls === 'm' && year > 2010 ? 30 : cls === 'b' ? (year > 2014 ? 90 : 160) : 60) : box === 'amt' ? (id.startsWith('smart-') ? 700 : id === 'lamborghini-aventador-svj' ? 170 : 260) : box === 'auto' ? (cls === 'd' || year < 2010 ? 420 : 300) : cls === 'r' ? 260 : year < 1975 ? 620 : cls === 'c' ? 480 : cls === 'd' ? 520 : cls === 's' ? 380 : 400;

// What each motorcycle has of electronics. S traction control, L wheelie control, E engine braking in steps, M power modes, P pit lane limiter, G launch control. Checked with the makers: BMW S 1000 RR, Hayabusa, Panigale. The others from memory.
const AIDS = { 'ducati-panigale-v4': 'SLEMG', 'aprilia-rsv4-rr': 'SLMG', 'bmw-s-1000-rr': 'SLEMPG', 'bmw-r-1250-gs': 'SLM', 'yamaha-yzf-r1': 'SLEMG', 'yamaha-mt-09': 'SLM', 'kawasaki-ninja-h2': 'SEMG', 'kawasaki-z900': 'SM', 'suzuki-hayabusa': 'SLEMG', 'honda-gold-wing': 'SM', 'triumph-street-triple-rs': 'SLM', 'triumph-bonneville-t120': 'SM', 'ktm-1290-super-duke-r': 'SLMG', 'ktm-690-duke': 'SM', 'vespa-gts-300': 'S' };
// MotoGP: everything but wheelie control from the first four-strokes. Ducati latched its suspension down for the start at the end of 2018 and everybody followed; lowering the back on the move came next, and from 2027 all of it is forbidden
export const aidsOf = c => !c ? { has: 'SLEMPG', hole: '', low: false } : !c.simple.bike ? null : c.cls === 'm' ? { has: c.year < 2007 ? 'SEMPG' : 'SLEMPG', hole: c.year < 2020 || c.year > 2026 ? '' : c.year === 2020 ? 'front' : 'both', low: c.year > 2020 && c.year < 2027 } : { has: AIDS[c.id] || '', hole: '', low: false };
// How motorcycles change gear. Milliseconds up, milliseconds down, hand on the clutch (2) or electronics (0), how loud the dogs bite.
// seamless: MotoGP since 2011-13, two gears ready at once and no pause in the push. quick: ignition cut going up and a blip by itself going down. up: only going up. The others pull the clutch.
const HANDS = { seamless: [30, 45, 0, 0.45], gp: [45, 150, 0, 0.6], quick: [50, 85, 0, 0.7], up: [60, 250, 0, 0.8], sport: [230, 270, 2, 0.8], road: [300, 330, 2, 0.95], slow: [420, 440, 2, 1.3] };
const BIKE = { 'ducati-panigale-v4': 'quick', 'aprilia-rsv4-rr': 'up', 'bmw-s-1000-rr': 'quick', 'bmw-r-1250-gs': 'quick', 'yamaha-yzf-r1': 'quick', 'yamaha-mt-09': 'quick', 'kawasaki-ninja-h2': 'up', 'suzuki-hayabusa': 'quick', 'triumph-street-triple-rs': 'quick', 'ktm-1290-super-duke-r': 'quick',
  'ducati-916': 'sport', 'honda-cbr-600-rr': 'sport', 'kawasaki-z900': 'sport', 'ktm-690-duke': 'sport', 'yamaha-mt-07': 'road', 'honda-cb-750-four': 'road', 'triumph-bonneville-t120': 'road', 'honda-gold-wing': 'road', 'royal-enfield-classic-350': 'slow', 'harley-davidson-fat-bob-114': 'slow' };
// Gearboxes of road bikes, first to last. Compared with makers' documents: the BMW, the Panigale, the CBR, the CB750 and the first four of the R1. The others from memory. Whoever is not here has the steps of a usual six-speed.
const STEPS = { 'bmw-s-1000-rr': '2.647 2.091 1.727 1.500 1.360 1.261', 'ducati-panigale-v4': '2.714 2.118 1.737 1.524 1.364 1.250', 'honda-cbr-600-rr': '2.750 2.000 1.666 1.444 1.304 1.208', 'honda-cb-750-four': '13.99 9.54 7.45 6.14 5.26', 'yamaha-yzf-r1': '2.600 2.176 1.842 1.579 1.381 1.250',
  'yamaha-mt-07': '2.846 2.125 1.632 1.300 1.091 0.964', 'yamaha-mt-09': '2.571 1.947 1.619 1.381 1.190 1.037', 'suzuki-hayabusa': '2.615 1.938 1.526 1.285 1.136 1.043', 'kawasaki-z900': '2.692 2.059 1.650 1.409 1.222 1.034', 'kawasaki-ninja-h2': '3.188 2.526 2.045 1.727 1.524 1.348',
  'royal-enfield-classic-350': '2.615 1.706 1.300 1.040 0.875', 'harley-davidson-fat-bob-114': '3.34 2.31 1.72 1.39 1.18 1.00', 'aprilia-rsv4-rr': '2.600 2.063 1.700 1.455 1.308 1.222' };
// How an engine is started. In the engine: which starter, how many turns before it fires, how loud the fuel pump is. On the page: a key that is turned and held, a button, the two together on a motorcycle.
// By make, class and year, from memory: nobody publishes a list. 'key' is also the knob of a Porsche, left of the wheel, that one turns in the same way.
const starterOf = (id, cls, year, diesel, bike) => { const race = cls === 'm' || cls === 'r' && year >= 1960, old = year < 1986, carb = year < (bike ? 1999 : 1985) && id !== 'ducati-916'; return { stKind: race ? 5 : bike ? 3 : old ? 2 : 1, stTurns: race ? 4 : carb ? 4 : diesel ? (old ? 4 : 2.3) : bike ? 2.8 : 2.1, prime: race || carb ? 0 : diesel ? 0.3 : bike ? 1 : year < 2012 ? 0.6 : 0.35 }; };
const KEYS = /^(lamborghini-(murcielago|gallardo|diablo)|pagani-zonda|lotus-|caterham|noble|tvr-|scania|volvo-fh)/, BUTTONS = /^(honda-s2000|bmw-m5-e60|renault-(megane|clio-rs)|bentley|chevrolet-corvette-(c6|z06))/, CHEAP = /^(Fiat|Dacia|Smart|Suzuki|Lada|Tata|Daihatsu|Daewoo|Abarth|Volvo Trucks|Scania|RAM|Škoda|SEAT)$/;
export const startOf = c => c.ev ? 'power' : c.cls === 'm' || c.cls === 'r' ? 'button' : c.simple.bike ? 'bike' : KEYS.test(c.id) ? 'key' : BUTTONS.test(c.id) && c.year > 1998 ? 'button' : c.brand === 'Porsche' ? (c.year < 2024 ? 'key' : 'button') : c.year < 2004 ? 'key' : /^(Ferrari|Bugatti|McLaren|Koenigsegg|Aston Martin|BMW|Pagani)$/.test(c.brand) ? 'button' : c.cls === 's' ? (c.year >= 2006 ? 'button' : 'key') : c.cls === 'p' ? (c.year >= 2012 && !CHEAP.test(c.brand) ? 'button' : 'key') : c.year >= 2016 && !CHEAP.test(c.brand) ? 'button' : 'key';
// How hard a car changes gear under full gas: a crack in the exhaust, a thump in the back. Robots with one clutch are the roughest, then the racing maps of the twin clutches.
const KICK = { 'audi-r8-v10': 1, 'lamborghini-aventador-svj': 1, 'lamborghini-huracan-evo': 0.95, 'lamborghini-murcielago-lp640': 0.9, 'lamborghini-gallardo-lp560': 0.95, 'ferrari-enzo': 0.95, 'ferrari-599-gtb': 0.85, 'ferrari-f430': 0.85, 'bmw-m5-e60': 0.95, 'lexus-lfa': 0.9, 'pagani-huayra': 0.85, 'mercedes-amg-gt-r': 0.8, 'porsche-911-gt3-rs': 0.85, 'nissan-gt-r': 0.75, 'audi-rs-3': 0.7, 'mercedes-amg-a-45-s': 0.7, 'hyundai-i30-n': 0.6, 'alfa-romeo-4c': 0.65, 'mercedes-c-63-amg': 0.5 };
const kickOf = (id, box, cls, diesel) => diesel ? 0 : KICK[id] ?? (cls === 'r' ? (box === 'manual' ? 0.5 : 0.9) : box === 'amt' ? 0.75 : box === 'dct' ? { s: 0.7, p: 0.4, d: 0 }[cls] ?? 0.3 : box === 'auto' ? { s: 0.25, p: 0.15 }[cls] ?? 0 : { s: 0.3, p: 0.2, c: 0.2 }[cls] ?? 0);

const words = s => Object.fromEntries(s.trim().split(/\s+/).filter(Boolean).map(w => { const [k, v] = w.split('='); return [k, isNaN(+v) ? v : +v]; }));
export const CARS = TABLE.trim().split('\n').map(line => {
  const [id, brand, model, year, cls, layout, eng, pw, tq, veh, opt, par] = line.split('|'), [bore, stroke, cr, redline] = eng.split(' ').map(Number);
  const [ps, psAt] = pw.split('@').map(Number), [nm, at] = tq.split('@'), [nmAt, nmTo] = at.split('-').map(Number), [mass, top] = veh.split(' ').map(Number);
  const L = SPECIAL[layout] ? { id: layout, ...SPECIAL[layout] } : layoutById(layout), cc = Math.PI / 4 * bore * bore * stroke * L.n / 1000;
  const racing = cls === 'r' || cls === 'm', o = words(opt), diesel = o.fuel === 'diesel', turbo = !!o.air, spec = ps / (cc / 1000) / (1 + 0.9 * (turbo ? o.boost : 0));
  const style = o.style ?? +(diesel ? 0.2 : Math.min(racing ? 1 : 0.88, Math.max(0.03, (spec - 50) / 88))).toFixed(2);
  const simple = { layout: SPECIAL[layout] ? 'custom' : layout, cc: Math.round(cc), style, air: o.air || 'na', boost: o.boost || 0.8, exhaust: o.exhaust || (cls === 'd' || id === 'volkswagen-maggiolino' ? 'quiet' : 'sport'), fuel: o.fuel || 'petrol', heads: o.heads || 4, top, ...(o.place ? { place: o.place } : {}), ...(o.front ? { front: o.front } : {}), ...(o.cvt ? { cvt: 1 } : {}), ...(o.bike ? { bike: 1 } : {}), drive: o.drive || 'rwd', grip: o.grip || { s: 1.15, p: 1.05, d: 0.95, c: 0.87, r: 1.4, m: 1.45, b: 1.12 }[cls] };
  if (SPECIAL[layout]) simple.custom = L;
  // modern direct injection cools the charge: the engine behaves as if the fuel were better than it is
  const ron = diesel ? 95 : racing ? (turbo ? 118 : 106) : +year >= 2005 ? (turbo ? 107 : 102) : turbo ? 102 : 99;
  // how the control unit holds the last revs: modern everyday cars gently, sports cars with a fast beat, old and American ones with a slow and hard one
  const hard = cls === 'c' || /^(ford-mustang|dodge-|nascar|chevrolet-camaro)/.test(id) || (cls === 'r' && +year < 1980), soft = diesel || (cls === 'd' && turbo) || /hybrid|rolls|bentley|cayenne|s-65/.test(id), lim = soft ? { limiter: 0, limHz: 18 } : hard ? { limiter: 2, limHz: 10 } : { limiter: 1, limHz: cls === 'd' ? 13 : racing ? 24 : 18 };
  // the drag that lets this power reach the declared top speed, when the speed is not held back by electronics or gears
  const v = top / 3.6, cda = +Math.min(cls === 'r' ? 1.1 : 0.75, Math.max(o.bike ? 0.2 : 0.5, (ps * 735.5 * 0.87 - 0.012 * mass * 9.81 * v) / (0.6 * v ** 3))).toFixed(2);
  const box = o.cvt ? 'cvt' : boxOf(id, o); simple.box = box;
  simple.fix = { bore, stroke, cr, redline, mass, cda, shiftKind: box === 'auto' ? 1 : box === 'manual' ? 2 : 0, shiftMs: shiftOf(box, id, cls, +year), ...lim, ron, ...words(par), ...(FIT[id] || {}) };
  if (o.bike && !o.cvt) {
    const how = BIKE[id] || (+year >= 2013 ? 'seamless' : 'gp'), [up, dn, hand, dogs] = HANDS[how]; Object.assign(simple.fix, { ...(cls === 'm' ? { edge: 0.5, spread: 1.3, tailDia: 76, pops: 0.55 } : +year < 1990 ? {} : { pops: 0.33 }), shiftMs: up, shiftDn: dn, shiftKind: hand, dogs, tcBite: cls === 'm' ? 0.8 : 0.1, ...(how === 'seamless' ? { seamless: 1 } : {}), ...(cls === 'm' || id === 'ducati-916' ? { dryClutch: id.startsWith('ducati') ? 1 : 0.5 } : {}) });
    const st = STEPS[id] && STEPS[id].split(' ').map(Number); if (st) { const top6 = redline * Math.PI / 30 * 0.31 / (top / 3.6) / 1.02 / 4, last = st[st.length - 1]; simple.fix.finalG = 4; simple.fix.gears = st.length; st.forEach((k, i) => (simple.fix['g' + (i + 1)] = +(top6 * k / last).toFixed(3))); }
  } else { const kick = kickOf(id, box, cls, diesel); simple.fix.dogs = { manual: cls === 'r' ? 0.6 : 0.4, amt: 0.5, seq: 0.7, dct: 0.2, auto: 0.14 }[box] ?? 0;      // the gear going in: a clack by hand, a knock in a racing box, a soft thud in an automatic
    if (kick) simple.fix.kick = kick; if (box === 'dct' && cls === 's') simple.fix.shiftMs = Math.round(150 - 60 * kick); if (kick && box === 'dct' && cls !== 's') simple.fix.shiftMs = Math.round(simple.fix.shiftMs * (1 - 0.3 * kick)); }
  for (const [k, v] of Object.entries(starterOf(id, cls, +year, diesel, o.bike))) simple.fix[k] ??= v;
  if (simple.fix.boost) simple.boost = simple.fix.boost;
  if (simple.fix.vvt) simple.fix.vvtLo = Math.round(redline * 0.028) * 10;
  return { id, brand, model, year: +year, cls, layout: L, cc, ps, psAt, nm: +nm, nmAt, nmTo: nmTo || 0, byHand: /headFlow=/.test(par), own: words(par), down: o.down ?? { s: 0.4, r: 1.2, b: 0 }[cls] ?? 0.1, simple };
});
// Electric cars: id | brand | model | year | class | PS | Nm (all motors together, at the motors) | highest motor speed | reduction | kg km/h drive | pole pairs, teeth of the pinion, order of the second pair of gears | sound, its pitch, how much of it, how much of the machine | sound deadening of the cabin, 0 none to 1 a limousine | extras
// Sounds: 0 only the machine, 1 reactor (the drive's own low orders made louder), 2 choir, 3 turbine, 4 a real combustion engine, 5 howling gears, 6 hover, 7 warp, 8 endless climb, 9 pulse.
// They are science fiction and they are ours: most of these cars play nothing in reality ("Motor only" on the page). Under them there is always the real machine, as loud as the cabin lets it be.
// Power and torque are the makers' figures. Known from the inside: the Tesla 3 and Y (31 teeth against 81), the i3 (order 25), the Leaf (order 24), the Zoe (orders near 8 and 48), the two gears
// at the back of the Taycan and the e-tron GT. The other teeth and poles are a reasonable guess, because hardly any maker publishes them. There is nothing to calibrate.
const VOLTS = `
tesla-model-s-plaid|Tesla|Model S Plaid|2021|s|1020|1420|20000|7.56|2162 322 awd|3 29 9.2|7 1.0 1.0 1.6|0.55
tesla-model-3-performance|Tesla|Model 3 Performance|2024|p|460|723|18100|9.04|1851 262 awd|3 31 8.4|7 1.3 0.85 1.3|0.45
tesla-model-y-long-range|Tesla|Model Y Long Range|2022|d|378|493|17900|9.04|1979 217 awd|3 31 8.4|6 1.15 0.7 1.0|0.5
tesla-roadster|Tesla|Roadster|2008|p|292|380|14000|8.28|1238 201 rwd|2 27 8.1|9 1.25 0.8 1.9|0.05
porsche-taycan-turbo-s|Porsche|Taycan Turbo S|2020|s|761|1050|16000|8.05|2295 260 awd|4 27 9.6|1 1.0 1.05 0.9|0.75|low=1.93
porsche-taycan-turbo-gt|Porsche|Taycan Turbo GT|2024|s|1034|1240|16000|8.05|2290 290 awd|4 27 9.6|1 1.06 1.2 1.4|0.4|low=1.93
audi-rs-e-tron-gt|Audi|RS e-tron GT|2021|s|646|830|16000|8.05|2347 250 awd|4 27 9.6|1 0.8 0.9 0.8|0.8|low=1.93
rimac-nevera|Rimac|Nevera|2021|s|1914|2340|17600|4.6|2300 412 awd|4 33 12|8 1.15 1.15 1.3|0.25
lucid-air-sapphire|Lucid|Air Sapphire|2023|s|1251|1940|20000|7.05|2424 330 awd|3 23 7.4|8 0.85 0.85 1.3|0.85
xiaomi-su7-ultra|Xiaomi|SU7 Ultra|2025|s|1548|1770|27200|9.2|2360 350 awd|4 23 7.0|3 1.25 1.0 1.4|0.5
hyundai-ioniq-5-n|Hyundai|Ioniq 5 N|2023|p|650|770|21000|10|2205 260 awd|4 25 8.0|4 1.0 1.0 0.6|0.55|engine=hyundai-i30-n red=8000 gears=8
kia-ev6-gt|Kia|EV6 GT|2022|p|585|740|21000|10|2200 260 awd|4 25 8.0|9 0.9 0.9 0.9|0.6
bmw-i4-m50|BMW|i4 M50|2021|p|544|795|14000|8.77|2215 225 awd|3 29 9.0|2 0.95 1.0 0.8|0.75
bmw-i3|BMW|i3|2013|d|170|250|11400|9.67|1195 150 rwd|6 25 8.1|2 1.4 0.6 1.2|0.3
mercedes-eqs-450|Mercedes|EQS 450+|2021|d|333|568|14000|9.5|2480 210 rwd|3 29 8.8|6 0.8 0.85 0.6|0.95
mg4-electric|MG|MG4 Electric|2022|d|204|250|16000|10.4|1685 160 rwd|4 25 7.6|9 1.45 0.65 1.2|0.25
volkswagen-id-3|Volkswagen|ID.3|2020|d|204|310|16000|11.53|1794 160 rwd|4 25 7.1|6 1.45 0.65 0.95|0.45
renault-5-e-tech|Renault|5 E-Tech|2024|d|150|245|16000|11.4|1449 150 fwd|2 23 7.4|9 1.1 0.75 1.0|0.4
renault-zoe|Renault|Zoe R135|2019|d|136|245|11200|9.32|1502 140 fwd|4 24 8.0|3 0.85 0.55 1.2|0.25
fiat-500e|Fiat|500e|2020|d|118|220|12800|9.6|1365 150 fwd|4 23 7.8|2 1.2 0.7 1.1|0.3
abarth-500e|Abarth|500e|2023|p|155|235|14000|9.6|1410 155 fwd|4 23 7.8|4 1.0 1.0 0.6|0.25|engine=abarth-595 red=6500 gears=1
mini-cooper-se|Mini|Cooper SE|2020|d|184|270|11400|8.7|1365 150 fwd|6 25 8.4|7 1.55 0.75 1.0|0.35
nissan-leaf|Nissan|Leaf|2018|d|150|320|10400|8.19|1580 144 fwd|4 17 7.6|3 1.05 0.55 1.2|0.35
dacia-spring|Dacia|Spring 65|2023|d|65|113|14000|9.9|975 125 fwd|4 21 7.0|6 1.7 0.45 1.5|0.0
`;
for (const line of VOLTS.trim().split('\n')) {
  const [id, brand, model, year, cls, ps, nm, red, ratio, veh, mot, say, road, more] = line.split('|'), [mass, top, drive] = veh.split(' '), [pp, z, mesh] = mot.split(' ').map(Number), [voice, tone, amt, whine] = say.split(' ').map(Number), seed = [...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 997, 7), v = top / 3.6, kw = ps * 0.73549875, base = Math.round(kw * 9549 / nm);
  const extra = Object.fromEntries((more || '').split(' ').filter(Boolean).map(q => q.split('='))), donor = extra.engine && CARS.find(c => c.id === extra.engine).simple;
  const fix = { ...(donor ? { ...donor.fix, evRed: +extra.red, evGears: +extra.gears, pops: 0.7, fuelCut: 0 } : { bore: 80, stroke: 80, cr: 10, forced: 0, pops: 0 }), redline: +red, idle: 0, mass: +mass, cda: { s: 0.5, p: 0.6, d: 0.65 }[cls], shiftKind: 0, shiftMs: 60, gears: 1, finalG: 4, g1: +(ratio / 4).toFixed(3), limiter: 0, inertia: +(0.02 + kw * 0.00012).toFixed(3), evKw: +kw.toFixed(1), evNm: +nm, evPoles: pp, evTeeth: z, evMesh: mesh, evLow: +(extra.low || 0), evHush: +road, evPwm: 9000, evSound: voice, evTone: tone, evAmt: amt, evWhine: whine, evSeed: seed, loud: { s: 0.85, p: 0.75, d: 0.5 }[cls] };
  // the red line is where the motor really gets in this car: at the declared top speed, a hair more
  const reach = v / 0.31 * ratio * 9.5493 * 1.02; if (reach < fix.redline) fix.redline = Math.round(reach / 50) * 50;
  const simple = { ...(donor ? { ...donor, custom: { ...(donor.custom || layoutById(donor.layout)), name: 'Electric' } } : { layout: 'custom', custom: { kind: 'I', n: 1, v: 0, fire: [0], name: 'Electric' }, cc: 402, style: 0.3, air: 'na', boost: 0.8, exhaust: 'quiet', fuel: 'petrol', heads: 4 }), ev: 1, top: +top, drive, box: 'ev', grip: { s: 1.15, p: 1.05, d: 0.95 }[cls], front: drive === 'fwd' ? 0.58 : 0.49, fix };
  CARS.push({ id, brand, model, year: +year, cls, ev: true, layout: simple.custom, cc: 0, ps: +ps, psAt: base, nm: +nm, nmAt: Math.round(base * 0.5), nmTo: 0, byHand: true, own: {}, down: { s: 0.3, p: 0.1, d: 0.05 }[cls], simple });
}
export const carById = id => CARS.find(c => c.id === id);
