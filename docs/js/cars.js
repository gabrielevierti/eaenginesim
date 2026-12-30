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
  'f12': { kind: 'V', n: 12, v: 180, fire: pair(I6, 180), name: '180° V12' },
  'w12': { kind: 'V', n: 12, v: 72, fire: pair(I6, 300), name: 'W12 (here as a V12)' },
  'w16': { kind: 'V', n: 16, v: 90, fire: pair(I8, 315), name: 'W16 (here as a V16)' },
};

// id | brand | model | year | class | layout | bore stroke compression redline | PS@rpm | Nm@from-to | kg km/h | options | parameters
// Three slow engines (byHand) were matched by hand: their numbers are all in the last column.
// class: s supercar, p sporty, d everyday, c classic, r racing. options: air, boost (bar, a first guess), fuel, heads, exhaust, place (rear, mid),
// style (0 calm .. 1 racing, when power per litre says the wrong thing), and for the road: drive (rwd unless said), front (share of the weight on the front wheels), cvt, down (downforce area, m2)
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
mclaren-720s|McLaren|720S|2017|s|v8f|93 73.5 8.7 8500|720@7500|770@5500-6500|1419 341|place=mid air=turbo boost=1.4 down=0.6|idle=900 gears=7
mclaren-f1|McLaren|F1|1993|s|v12|86 87 11 7500|627@7400|650@5600|1138 386|front=0.42|idle=850 itb=1
mclaren-p1|McLaren|P1 (V8)|2013|s|v8f|93 69.9 8.7 8300|737@7500|720@4000|1490 350|place=mid air=turbo boost=1.6 down=1.9|idle=950 gears=7
mclaren-570s|McLaren|570S|2015|s|v8f|93 69.9 8.7 8200|570@7500|600@5000-6500|1440 328|place=mid air=turbo boost=1.1|idle=900 gears=7
mclaren-senna|McLaren|Senna|2018|s|v8f|93 73.5 8.7 8500|800@7250|800@5500-6700|1309 340|place=mid air=turbo boost=1.4 exhaust=open down=2.7|idle=950 gears=7
mclaren-artura|McLaren|Artura (V6)|2022|s|v6-120|84 90 9.8 8500|585@7500|585@2250-7000|1498 330|place=mid air=turbo boost=1.4|idle=900 gears=8
mclaren-mp4-4|McLaren|MP4/4 (Formula 1)|1988|r|v6-80|79 50.8 9.4 13000|685@12300|424@10000|540 335|place=mid air=turbo boost=1.5 exhaust=open down=3.2|idle=3000 itb=1 cat=0 limiter=2 limHz=12
bugatti-chiron|Bugatti|Chiron|2016|s|w16|86 86 8.3 6800|1500@6700|1600@2000-6000|1995 420|drive=awd front=0.43 air=turbo boost=1.6|idle=750 gears=7
bugatti-veyron|Bugatti|Veyron 16.4|2005|s|w16|86 86 9 6500|1001@6000|1250@2200-5500|1888 407|front=0.42 drive=awd air=turbo boost=1.1|idle=800 gears=7
pagani-huayra|Pagani|Huayra|2012|s|v12|82.6 93 9 6500|730@5800|1000@2250-4500|1350 370|front=0.44 air=turbo boost=1 down=0.7|idle=750 nEx=1 dEx=38 gears=7
pagani-zonda-s|Pagani|Zonda S 7.3|2002|s|v12|91.5 92.4 10 6800|555@5900|750@4050|1250 335|front=0.42|idle=850
maserati-mc20|Maserati|MC20|2020|s|v6-90u|88 82 11 8000|630@7500|730@3000-5500|1475 325|place=mid air=turbo boost=1.6|idle=900 gears=8
maserati-granturismo-s|Maserati|GranTurismo S|2008|s|v8|94 84.5 11.25 7500|440@7000|490@4750|1880 295||idle=750 vvt=20
maserati-ghibli-s|Maserati|Ghibli S|2013|p|v6|86.5 84.5 9.7 6500|410@5500|550@1750-5000|1810 284|air=turbo boost=1.1|idle=700 gears=8
aston-martin-db9|Aston Martin|DB9|2004|p|v12|89 79.5 10.3 7000|456@6000|570@5000|1760 300||idle=800
aston-martin-vantage|Aston Martin|Vantage|2018|s|v8|83 92 10.5 7000|510@6000|685@2000-5000|1630 314|air=turbo boost=1.2|idle=700 gears=8
aston-martin-db5|Aston Martin|DB5|1963|c|i6|96 92 8.9 6000|286@5500|390@3850|1465 233|heads=2|idle=750 cat=0 gears=5
lexus-lfa|Lexus|LFA|2010|s|v10|88 79 12 9000|560@8700|480@7000|1480 325||idle=950 itb=1 vvt=25
lexus-is-f|Lexus|IS F|2007|p|v8|94 89.5 11.8 6900|423@6600|505@5200|1714 270||idle=650 vvt=25 gears=8
lexus-lc-500|Lexus|LC 500|2017|p|v8|94 89.5 12.3 7300|477@7100|540@4800|1935 270||idle=650 vvt=25 gears=8
ford-gt40|Ford|GT40 Mk II|1966|c|v8|107.5 96 10.5 6800|492@6200|644@3200|1200 330|place=mid heads=2|idle=950 cat=0 gears=5
ford-fiesta-1-0-ecoboost|Ford|Fiesta 1.0 EcoBoost 100|2017|d|i3|71.9 82 10 6300|100@4500|170@1500-4000|1144 183|drive=fwd air=turbo boost=0.9|idle=850
ford-fiesta-st|Ford|Fiesta ST|2018|p|i3|84 90 9.7 6500|200@6000|290@1600-4000|1187 232|drive=fwd air=turbo boost=1.4|idle=850
ford-focus-rs-mk2|Ford|Focus RS (Mk2)|2009|p|i5|83 93.2 8.5 7000|305@6500|440@2300-4500|1467 263|drive=fwd air=turbo boost=1.4|idle=800
ford-mustang-gt|Ford|Mustang GT 5.0|2018|p|v8|93 92.7 12 7400|466@7000|569@4600|1756 250||idle=700 vvt=30
ford-shelby-gt350|Ford|Mustang Shelby GT350|2015|p|v8f|94 93 12 8250|533@7500|582@4750|1705 290||idle=850 vvt=30
ford-focus-rs-mk3|Ford|Focus RS (Mk3)|2016|p|i4|87.5 94 9.4 6800|350@6000|440@2000-4500|1524 266|drive=awd air=turbo boost=1.4|idle=800
ford-escort-rs-cosworth|Ford|Escort RS Cosworth|1992|c|i4|90.8 77 8 7000|227@6250|304@3500|1275 232|drive=awd air=turbo boost=0.8|idle=900 gears=5
ford-sierra-rs-cosworth|Ford|Sierra RS Cosworth|1986|c|i4|90.8 77 8 7000|204@6000|276@4500|1205 240|air=turbo boost=0.6|idle=900 cat=0 gears=5
ford-gt-2005|Ford|GT (2005)|2004|s|v8|90.2 105.8 8.4 6500|558@6300|678@4500|1520 330|place=mid air=super boost=0.8|idle=800
ford-gt-2017|Ford|GT (2017)|2017|s|v6|92.5 86.7 10 7000|656@6250|746@5900|1385 347|place=mid air=turbo boost=1.4 down=0.9|idle=850 gears=7
ford-f-150-raptor|Ford|F-150 Raptor|2017|p|v6|92.5 86.7 10.5 6200|450@5000|691@3500|2500 172|drive=awd air=turbo boost=1.2|idle=650 gears=8 cda=1.4
mercedes-amg-gt-r|Mercedes-AMG|GT R|2016|s|v8|83 92 10.5 7000|585@6250|700@2100-5500|1575 318|air=turbo boost=1.3|idle=700 gears=7
mercedes-amg-a-45-s|Mercedes-AMG|A 45 S|2019|p|i4|83 92 9 7200|421@6750|500@5000-5250|1550 270|drive=awd air=turbo boost=2|idle=800 gears=8
mercedes-g-63|Mercedes-AMG|G 63|2018|p|v8|83 92 8.6 7000|585@6000|850@2500-3500|2485 220|drive=awd air=turbo boost=1.3|idle=650 gears=8 cda=1.2
mercedes-sls-amg|Mercedes-Benz|SLS AMG|2010|s|v8|102.2 94.6 11.3 7200|571@6800|650@4750|1620 317||idle=750 vvt=25 gears=7
mercedes-a-200|Mercedes-Benz|A 200|2018|d|i4|72.2 81.4 10.6 6500|163@5500|250@1620-4000|1375 225|drive=fwd air=turbo boost=1|idle=750 gears=7
mercedes-c-220-d|Mercedes-Benz|C 220 d|2018|d|i4|82 92.3 15.5 4800|194@3800|400@1600-2800|1625 240|air=turbo boost=1.8 fuel=diesel|idle=720 gears=8
mercedes-c-63-amg|Mercedes-Benz|C 63 AMG (W204)|2008|p|v8|102.2 94.6 11.3 7200|457@6800|600@5000|1655 250||idle=650 vvt=25 gears=7
mercedes-300-sl|Mercedes-Benz|300 SL|1954|c|i6|85 88 8.55 6400|215@5800|275@4600|1295 235|heads=2|idle=800 cat=0 gears=4
mercedes-190-e-evo-2|Mercedes-Benz|190 E 2.5-16 Evo II|1990|c|i4|97.3 82.8 10.5 7700|235@7200|245@5500|1340 250||idle=950 gears=5 vvt=0
mercedes-slr-mclaren|Mercedes-Benz|SLR McLaren|2003|s|v8|97 92 8.8 7000|626@6500|780@3250-5000|1768 334|air=super boost=0.9|idle=750 nEx=1 dEx=42 gears=5
mercedes-s-65-amg|Mercedes-Benz|S 65 AMG|2013|p|v12|82.6 93 9 6000|630@5100|1000@2300-4300|2250 250|air=turbo boost=1|idle=600 nEx=1 dEx=38 gears=7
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
bmw-2002-turbo|BMW|2002 Turbo|1973|c|i4|89 80 6.9 6500|170@5800|240@4000|1080 211|heads=2 air=turbo boost=0.55|idle=900 cat=0 gears=4
bmw-i8|BMW|i8 (3 cilindri)|2014|p|i3|82 94.6 9.5 6500|231@5800|320@3700|1485 250|place=mid drive=awd air=turbo boost=1.5|idle=850
audi-r8-v10|Audi|R8 V10 performance|2019|s|v10-90|84.5 92.8 12.7 8500|620@8000|580@6600|1595 331|drive=awd front=0.42|idle=900 vvt=25 gears=7
audi-rs-3|Audi|RS 3|2021|p|i5|82.5 92.8 10 7000|400@5800|500@2250-5600|1575 250|drive=awd air=turbo boost=1.5|idle=750 gears=7
audi-rs-6|Audi|RS 6 Avant (C8)|2019|p|v8|86 86 10.1 6800|600@6000|800@2050-4500|2075 250|drive=awd air=turbo boost=1.4|idle=700 gears=8
audi-sport-quattro|Audi|Sport quattro|1984|c|i5|79.3 86.4 8 7200|306@6700|350@3700|1298 250|drive=awd air=turbo boost=1.1|idle=850 cat=0 gears=5
audi-s3|Audi|S3|2020|p|i4|82.5 92.8 9.3 6800|310@5500|400@2000-5450|1575 250|drive=awd air=turbo boost=1.3|idle=750 gears=7
audi-rs-4-b7|Audi|RS 4 (B7)|2005|p|v8|84.5 92.8 12.5 8250|420@7800|430@5500|1650 250|drive=awd|idle=750 vvt=25
audi-r8-v8|Audi|R8 V8|2007|s|v8|84.5 92.8 12.5 8250|420@7800|430@5500|1560 301|place=mid drive=awd|idle=800 vvt=25
audi-a6-50-tdi|Audi|A6 50 TDI|2018|d|v6-90|83 91.4 16 4800|286@3600|620@2250-3000|1825 250|drive=awd fuel=diesel air=turbo boost=1.8|idle=650 gears=8
audi-a1-25-tfsi|Audi|A1 25 TFSI|2018|d|i3|74.5 76.4 10.5 6300|95@5200|175@1500-3500|1105 190|drive=fwd air=turbo boost=0.9|idle=850 gears=5
audi-sport-quattro-s1|Audi|Sport Quattro S1 (Rally)|1985|r|i5|79.3 85.5 7.5 8300|476@7500|480@5500|1090 260|drive=awd air=turbo boost=1.6 exhaust=open down=0.9|idle=1300 cat=0 gears=6
volkswagen-golf-gti|Volkswagen|Golf GTI (Mk8)|2020|p|i4|82.5 92.8 9.6 6700|245@5250|370@1600-4300|1463 250|drive=fwd air=turbo boost=1.3|idle=750
volkswagen-golf-r32|Volkswagen|Golf R32 (Mk5)|2005|p|i6|84 95.9 11.3 6700|250@6300|320@2500-3000|1590 250|drive=awd|idle=750 priUneven=0.25 vvt=25
volkswagen-golf-1-5-tsi|Volkswagen|Golf 1.5 TSI|2019|d|i4|74.5 85.9 10.5 6200|150@5000|250@1500-3500|1340 224|drive=fwd air=turbo boost=1|idle=750
volkswagen-golf-2-0-tdi|Volkswagen|Golf 2.0 TDI|2017|d|i4|81 95.5 16.2 5000|150@3500|340@1750-3000|1390 216|drive=fwd air=turbo boost=1.5 fuel=diesel|idle=780
volkswagen-maggiolino|Volkswagen|Maggiolino 1600|1971|c|b4|85.5 69 7.5 4800|50@4000|106@2800|870 130|place=rear heads=2|idle=850 cat=0 priUneven=0.2 thrDia=19.4 ca50=24 lamFull=0.84 headFlow=0.8 inDur=182 exDur=182 runLen=400 friction=1.85 gears=4
volkswagen-golf-gti-mk1|Volkswagen|Golf GTI (1976)|1976|c|i4|79.5 80 9.5 6900|110@6100|140@5000|810 182|drive=fwd heads=2|idle=900 cat=0 gears=4
volkswagen-golf-r|Volkswagen|Golf R|2020|p|i4|82.5 92.8 9.3 6800|320@5500|420@2100-5350|1551 250|drive=awd air=turbo boost=1.3|idle=750 gears=7
volkswagen-polo-gti|Volkswagen|Polo GTI|2021|p|i4|82.5 92.8 11.65 6500|207@4800|320@1500-4500|1286 240|drive=fwd air=turbo boost=0.8|idle=750 gears=7
volkswagen-up-gti|Volkswagen|up! GTI|2018|d|i3|74.5 76.4 10.5 6500|115@5200|200@2000-3500|995 196|drive=fwd air=turbo boost=1.1|idle=850
volkswagen-corrado-vr6|Volkswagen|Corrado VR6|1991|c|i6|82 90.3 10 6700|190@5800|245@4200|1240 235|drive=fwd heads=2|idle=850 gears=5
seat-ibiza-1-0-tsi|SEAT|Ibiza 1.0 TSI 95|2017|d|i3|74.5 76.4 10.5 6300|95@5500|175@1500-3500|1091 182|drive=fwd air=turbo boost=0.9|idle=800
skoda-fabia-1-0-mpi|Škoda|Fabia 1.0 MPI|2014|d|i3|74.5 76.4 10.5 6600|75@6200|95@3000-4300|1055 172|drive=fwd|idle=800 gears=5
fiat-panda-1-2|Fiat|Panda 1.2|2012|d|i4|70.8 78.9 11.1 6200|69@5500|102@3000|940 164|drive=fwd heads=2|idle=750 gears=5
fiat-500-twinair|Fiat|500 TwinAir|2010|d|i2-360|80.5 86 10 6000|85@5500|145@1900-3000|930 173|drive=fwd air=turbo boost=0.9|idle=850 gears=5
fiat-punto-1-3-multijet|Fiat|Grande Punto 1.3 Multijet|2005|d|i4|69.6 82 16.8 4800|95@4000|200@1500-2500|1130 175|drive=fwd air=turbo boost=1.3 fuel=diesel|idle=800 gears=5
fiat-500-1-2|Fiat|500 1.2|2007|d|i4|70.8 78.9 11.1 6300|69@5500|102@3000|865 160|drive=fwd heads=2|idle=800 gears=5
fiat-panda-hybrid|Fiat|Panda 1.0 Hybrid|2020|d|i3|70 86.5 12 6300|70@6000|92@3500|980 164|drive=fwd heads=2|idle=850
fiat-tipo-1-4|Fiat|Tipo 1.4|2015|d|i4|72 84 11.1 6700|95@6000|127@4500|1195 185|drive=fwd|idle=750
fiat-punto-gt|Fiat|Punto GT|1993|c|i4|80.5 67.4 7.8 6500|133@5750|204@3000|1000 200|drive=fwd heads=2 air=turbo boost=0.8|idle=850 gears=5
fiat-uno-turbo|Fiat|Uno Turbo i.e.|1985|c|i4|80.5 63.9 8 6500|105@5750|147@3200|845 200|drive=fwd heads=2 air=turbo boost=0.6|idle=850 cat=0 gears=5
fiat-coupe-20v-turbo|Fiat|Coupé 20V Turbo|1996|c|i5|82 75.6 8.5 6800|220@5750|310@2500|1310 250|drive=fwd air=turbo boost=0.9|idle=850 gears=6
fiat-500-1968|Fiat|500 F (1965)|1965|c|i2-360|67.4 70 7.1 5400|18@4600|30@3000|500 95|place=rear heads=2 exhaust=quiet|idle=800 cat=0 gears=4 thrDia=20 ca50=20 lamFull=0.84
abarth-595|Abarth|595 Competizione|2016|p|i4|72 84 9 6500|180@5500|250@3000-4500|1045 225|drive=fwd air=turbo boost=1.4|idle=850 gears=5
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
lancia-delta-integrale|Lancia|Delta HF Integrale Evo|1991|c|i4|84 90 8 6500|210@5750|300@3500|1300 220|drive=awd air=turbo boost=1|idle=850 cat=0 gears=5
lancia-stratos|Lancia|Stratos|1973|c|v6|92.5 60 9 7800|190@7000|226@4000|980 230|place=mid heads=2|idle=950 cat=0 gears=5
lancia-037|Lancia|037 Stradale|1982|c|i4|84 90 7.5 7500|205@7000|226@5000|1170 220|place=mid air=super boost=0.5|idle=950 cat=0 gears=5
lancia-ypsilon-1-2|Lancia|Ypsilon 1.2|2011|d|i4|70.8 78.9 11.1 6300|69@5500|102@3000|965 163|drive=fwd heads=2|idle=800 gears=5
lancia-thema-8-32|Lancia|Thema 8.32|1986|c|v8|81 71 10.5 7200|215@6750|285@4500|1400 240|drive=fwd|idle=850 cat=0 gears=5
renault-clio-tce-90|Renault|Clio TCe 90|2019|d|i3|72.2 81.3 11 6000|90@5000|160@2100-3750|1115 180|drive=fwd air=turbo boost=0.8|idle=800 gears=5
renault-clio-dci-90|Renault|Clio 1.5 dCi 90|2012|d|i4|76 80.5 15.5 5000|90@4000|220@1750-2500|1071 180|drive=fwd air=turbo boost=1.2 fuel=diesel|idle=800 gears=5
renault-clio-williams|Renault|Clio Williams|1993|c|i4|82.7 93 10 7000|147@6100|175@4500|990 215|drive=fwd|idle=950 gears=5
renault-clio-rs-200|Renault|Clio RS 200|2009|p|i4|82.7 93 11.5 7500|201@7100|215@5400|1204 225|drive=fwd|idle=900
renault-megane-rs-trophy|Renault|Mégane RS Trophy|2018|p|i4|79.7 90.1 8.9 7000|300@6000|420@2900-4800|1419 262|drive=fwd air=turbo boost=1.4|idle=800
renault-5-turbo|Renault|5 Turbo|1980|c|i4|76 77 7 6500|160@6000|221@3250|970 200|place=mid heads=2 air=turbo boost=0.86|idle=900 cat=0 gears=5
renault-twingo-1-2|Renault|Twingo 1.2 16V|2007|d|i4|69 76.8 9.8 6300|75@5500|107@4250|950 170|drive=fwd|idle=750 gears=5
renault-megane-dci-110|Renault|Mégane 1.5 dCi 110|2016|d|i4|76 80.5 15.5 5000|110@4000|260@1750-2500|1318 187|drive=fwd heads=2 fuel=diesel air=turbo boost=1.4|idle=780
dacia-sandero-sce-75|Dacia|Sandero SCe 75|2016|d|i3|71 84.1 10.5 6500|75@6300|97@4250|1010 158|drive=fwd|idle=800 gears=5
dacia-duster-tce-130|Dacia|Duster TCe 130|2019|d|i4|72.2 81.3 10.5 6200|130@5000|240@1600-3500|1234 191|drive=fwd air=turbo boost=1|idle=750
peugeot-208-puretech-100|Peugeot|208 PureTech 100|2019|d|i3|75 90.5 10.5 6000|100@5500|205@1750-3000|1090 188|drive=fwd air=turbo boost=1.1|idle=800
peugeot-205-gti|Peugeot|205 GTI 1.9|1986|c|i4|83 88 9.6 6600|130@6000|165@4750|875 206|drive=fwd heads=2|idle=850 cat=0 gears=5
peugeot-308-gti|Peugeot|308 GTi 270|2015|p|i4|77 85.8 9.2 6700|270@6000|330@1900-5000|1205 250|drive=fwd air=turbo boost=1.4|idle=800
peugeot-206-1-4-hdi|Peugeot|206 1.4 HDi|2001|d|i4|73.7 82 18 5000|68@4000|160@1750|980 168|drive=fwd heads=2 fuel=diesel air=turbo boost=0.9|idle=780 gears=5
peugeot-3008-bluehdi-130|Peugeot|3008 BlueHDi 130|2018|d|i4|75 84.8 16.5 5000|130@3750|300@1750-2500|1320 192|drive=fwd fuel=diesel air=turbo boost=1.5|idle=750 gears=8
citroen-c3-puretech-83|Citroën|C3 PureTech 83|2016|d|i3|75 90.5 11 6300|83@5750|118@2750|1055 168|drive=fwd|idle=800 vvt=20 gears=5
citroen-saxo-vts|Citroën|Saxo VTS|1997|c|i4|78.5 82 10.8 7200|120@6600|145@5200|935 205|drive=fwd|idle=850 gears=5
citroen-2cv|Citroën|2CV 6|1970|c|b2|74 70 8.5 6600|29@5750|39@3500|560 115|drive=fwd heads=2 exhaust=quiet|idle=800 cat=0 gears=4 cda=0.8
opel-corsa-1-2|Opel|Corsa 1.2 75|2019|d|i3|75 90.5 11 6200|75@5750|118@2750|1055 174|drive=fwd|idle=800 vvt=20 gears=5
opel-corsa-opc|Opel|Corsa OPC|2007|p|i4|79 81.5 8.8 6500|192@5850|230@1980-5800|1203 225|drive=fwd air=turbo boost=0.9|idle=800
opel-kadett-gsi-16v|Opel|Kadett GSi 16V|1988|c|i4|86 86 10.5 6800|150@6000|196@4800|1000 217|drive=fwd|idle=900 gears=5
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
nissan-gt-r|Nissan|GT-R (R35)|2016|s|v6|95.5 88.4 9 7100|570@6800|637@3300-5800|1752 315|drive=awd air=turbo boost=1.1|idle=800
nissan-skyline-gt-r-r34|Nissan|Skyline GT-R (R34)|1999|c|i6|86 73.7 8.5 8000|280@6800|392@4400|1560 250|drive=awd air=turbo boost=0.9|idle=950 itb=1
nissan-qashqai-1-3|Nissan|Qashqai 1.3 DIG-T|2018|d|i4|72.2 81.4 10.5 6200|140@5000|240@1600-3500|1375 193|drive=fwd air=turbo boost=1|idle=750
nissan-370z|Nissan|370Z|2009|p|v6|95.5 86 11 7500|328@7000|363@5200|1496 250||idle=750 vvt=25
nissan-350z|Nissan|350Z|2002|p|v6|95.5 81.4 10.3 6600|280@6200|363@4800|1525 250||idle=700 vvt=20
nissan-silvia-s15|Nissan|Silvia Spec-R (S15)|1999|c|i4|86 86 8.5 7200|250@6400|275@4800|1240 240|air=turbo boost=0.7|idle=850
nissan-z|Nissan|Z|2022|p|v6|86 86 10.3 7000|405@6400|475@1600-5600|1610 250|air=turbo boost=0.9|idle=700
nissan-240z|Nissan|240Z|1969|c|i6|83 73.7 9 7000|130@5600|196@4400|1044 200|heads=2|idle=800 cat=0 gears=5
honda-nsx|Honda|NSX 3.0|1990|c|v6-90|90 78 10.2 8000|274@7300|284@5400|1370 270|place=mid|idle=800 vvl=1 vvlRpm=5800 gears=5
honda-s2000|Honda|S2000|1999|p|i4|87 84 11 9000|240@8300|208@7500|1260 241||idle=900 vvl=1 vvlRpm=5850
honda-civic-type-r|Honda|Civic Type R (FL5)|2022|p|i4|86 85.9 9.8 7000|329@6500|420@2200-4000|1429 275|drive=fwd air=turbo boost=1.6|idle=800
honda-civic-1-5-turbo|Honda|Civic 1.5 Turbo|2017|d|i4|73 89.5 10.6 6500|182@5500|240@1900-5000|1340 220|drive=fwd air=turbo boost=1.1|idle=750
honda-integra-type-r|Honda|Integra Type R (DC2)|1995|c|i4|81 87.2 11.1 8600|190@7900|178@7300|1140 233|drive=fwd|idle=900 vvl=1 vvlRpm=6000 gears=5
honda-civic-type-r-ek9|Honda|Civic Type R (EK9)|1997|c|i4|81 77.4 10.8 8900|185@8200|160@7500|1050 225|drive=fwd|idle=900 vvl=1 vvlRpm=6200 gears=5
honda-civic-type-r-ep3|Honda|Civic Type R (EP3)|2001|p|i4|86 86 11 8100|200@7400|196@5900|1204 235|drive=fwd|idle=800 vvl=1 vvlRpm=5900
honda-nsx-2016|Honda|NSX (V6, 2016)|2016|s|v6-75|91 89.5 10 7500|507@7000|550@2000-6000|1763 308|place=mid drive=awd air=turbo boost=1.05|idle=850 gears=8
honda-s800|Honda|S800|1966|c|i4|60 70 9.2 8700|70@8000|66@6000|755 160|heads=2|idle=1000 itb=1 cat=0 gears=4
mazda-mx-5|Mazda|MX-5 2.0|2018|p|i4|83.5 91.2 13 7500|184@7000|205@4000|1070 219||idle=800 vvt=30
mazda-mx-5-na|Mazda|MX-5 (NA)|1989|c|i4|78 83.6 9.4 7200|115@6500|135@5500|955 195||idle=850 gears=5 vvt=0
mazda-3-mps|Mazda|3 MPS|2006|p|i4|87.5 94 9.5 6700|260@5500|380@3000|1385 250|drive=fwd air=turbo boost=1.05|idle=750
mazda-cx-5-2-2d|Mazda|CX-5 2.2 D|2012|d|i4|86 94.3 14 5200|150@4500|380@1800-2600|1520 202|drive=fwd fuel=diesel air=turbo boost=1.4|idle=750 inDur=190 exDur=190
subaru-impreza-wrx-sti|Subaru|Impreza WRX STI|2014|p|b4|99.5 79 8.2 7000|300@6000|407@4000|1534 255|drive=awd air=turbo boost=1.1|idle=800 priUneven=0.32
subaru-impreza-22b|Subaru|Impreza 22B STi|1998|c|b4|96.9 75 8 7500|280@6000|363@3200|1270 248|drive=awd air=turbo boost=0.9|idle=800 gears=5 priUneven=0.28
mitsubishi-lancer-evo-ix|Mitsubishi|Lancer Evolution IX|2005|p|i4|85 88 8.8 7500|280@6500|355@3500|1410 250|drive=awd air=turbo boost=1.2|idle=850
mitsubishi-lancer-evo-vi|Mitsubishi|Lancer Evo VI TME|1999|c|i4|85 88 8.8 7500|280@6500|373@2750|1360 241|drive=awd air=turbo boost=1.1|idle=850 gears=5
mitsubishi-3000gt-vr4|Mitsubishi|3000GT VR-4|1990|c|v6|91.1 76 8 7000|286@6000|407@3000|1740 250|drive=awd air=turbo boost=0.7|idle=750 gears=5
hyundai-i20-n|Hyundai|i20 N|2021|p|i4|77 85.4 10 6800|204@5500|275@1750-4500|1190 230|drive=fwd air=turbo boost=1.2|idle=800
hyundai-i30-n|Hyundai|i30 N Performance|2021|p|i4|86 86 9.5 6800|280@5500|392@2100-4700|1429 250|drive=fwd air=turbo boost=1.4|idle=800
hyundai-i10-1-0|Hyundai|i10 1.0|2019|d|i3|71 84 11 6300|67@5500|96@3750|920 156|drive=fwd|idle=800 gears=5
kia-picanto-1-0|Kia|Picanto 1.0|2017|d|i3|71 84 11 6300|67@5500|96@3750|860 161|drive=fwd|idle=800 gears=5
kia-stinger-gt|Kia|Stinger GT|2017|p|v6|92 83.8 10 6700|370@6000|510@1300-4500|1784 270|air=turbo boost=0.9|idle=700 gears=8
suzuki-swift-sport|Suzuki|Swift Sport 1.4|2018|p|i4|73 81.9 9.9 6200|140@5500|230@2500-3500|970 210|drive=fwd air=turbo boost=1|idle=750
suzuki-swift-1-2|Suzuki|Swift 1.2|2017|d|i4|73 74.2 12 6500|90@6000|120@4400|865 180|drive=fwd|idle=800 gears=5
suzuki-jimny|Suzuki|Jimny 1.5|2018|d|i4|74 85 10 6500|102@6000|130@4000|1135 145|drive=awd|idle=750 gears=5 cda=0.95
suzuki-cappuccino|Suzuki|Cappuccino|1991|c|i3|65 66 8.3 8500|64@6500|85@4000|700 140|air=turbo boost=0.7|idle=950 gears=5
chevrolet-corvette-z06|Chevrolet|Corvette Z06 (C8)|2022|s|v8f|104.25 80 12.5 8600|679@8400|624@6300|1560 315|place=mid|idle=850 vvt=25 gears=8
chevrolet-corvette-stingray|Chevrolet|Corvette Stingray (C8)|2019|p|v8|103.25 92 11.5 6600|502@6450|637@5150|1530 296|place=mid heads=2|idle=650 gears=8
chevrolet-corvette-zr1-c6|Chevrolet|Corvette ZR1 (C6)|2008|s|v8|103.25 92 9.1 6600|647@6500|819@3800|1519 330|heads=2 air=super boost=0.72|idle=700
chevrolet-camaro-ss|Chevrolet|Camaro SS|2015|p|v8|103.25 92 11.5 6600|461@6000|617@4400|1670 270|heads=2|idle=600
chevrolet-camaro-z28-1969|Chevrolet|Camaro Z/28 (1969)|1969|c|v8|101.6 76.2 11 7000|294@5800|393@4200|1500 215|heads=2 style=0.45|idle=900 cat=0 gears=4
dodge-challenger-hellcat|Dodge|Challenger SRT Hellcat|2015|p|v8|103.9 90.9 9.5 6200|717@6000|881@4000-4800|2018 320|air=super boost=0.8 heads=2|idle=750 gears=8
dodge-viper|Dodge|Viper SRT-10|2008|s|v10-90|103 100.6 10.2 6400|608@6100|760@5000|1565 325|heads=2|idle=750
dodge-charger-rt-1969|Dodge|Charger R/T 440 (1969)|1969|c|v8|109.7 95.25 10.1 5600|380@4600|651@3200|1750 210|heads=2|idle=750 cat=0 gears=4
jaguar-f-type-r|Jaguar|F-Type R|2014|p|v8|92.5 93 9.5 6800|550@6500|680@2500-5500|1650 300|drive=awd air=super boost=0.8|idle=650 gears=8
jaguar-e-type|Jaguar|E-Type 4.2|1964|c|i6|92.07 106 9 5700|269@5400|384@4000|1250 241|heads=2|idle=700 cat=0 gears=4
jaguar-xj220|Jaguar|XJ220|1992|s|v6-90|94 84 8.3 7400|549@7200|644@4500|1470 341|place=mid air=turbo boost=1.2|idle=900 gears=5
jeep-renegade-1-3|Jeep|Renegade 1.3 T4|2018|d|i4|70 86.5 10.5 6200|150@5250|270@1850-3500|1395 197|drive=fwd air=turbo boost=1.4|idle=750
mini-cooper-s|MINI|Cooper S (F56)|2014|p|i4|82 94.6 11 6500|192@5000|280@1350-4600|1160 235|drive=fwd air=turbo boost=0.9|idle=750
volvo-850-r|Volvo|850 R|1996|c|i5|81 90 8.5 6200|250@5400|350@2400-5000|1490 250|drive=fwd air=turbo boost=1|idle=800 gears=5
volvo-xc60-d4|Volvo|XC60 D4|2017|d|i4|82 93.2 15.8 5000|190@4250|400@1750-2500|1750 205|drive=fwd fuel=diesel air=turbo boost=1.8|idle=750 gears=8 cda=0.8
koenigsegg-jesko|Koenigsegg|Jesko|2019|s|v8f|92 95.25 8.6 8500|1280@7800|1500@5100|1420 480|place=mid air=turbo boost=1.8 down=2.8|idle=950 gears=8
lotus-elise|Lotus|Elise S1|1996|p|i4|80 89.3 10.5 7000|120@5500|165@3000|725 200|place=mid|idle=900 gears=5
lotus-emira-v6|Lotus|Emira V6|2022|p|v6|94 83 10.8 7000|405@6800|420@2700-6700|1405 290|place=mid air=super boost=0.5|idle=800
lotus-72-dfv|Lotus|72 Cosworth (Formula 1)|1970|r|v8f|85.7 64.9 11 10800|440@10000|360@8000|540 300|place=mid exhaust=open down=1.4|idle=2000 itb=1 cat=0 gears=5
alpine-a110|Alpine|A110|2017|p|i4|79.7 90.1 8.9 7000|252@6000|320@2000-5000|1103 250|place=mid air=turbo boost=1.1|idle=800 gears=7
cupra-formentor-vz|Cupra|Formentor VZ|2020|p|i4|82.5 92.8 9.3 6800|310@5500|400@2000-5450|1569 250|drive=awd air=turbo boost=1.3|idle=750 gears=7
skoda-octavia-rs|Skoda|Octavia RS|2020|p|i4|82.5 92.8 9.6 6700|245@5250|370@1600-4300|1445 250|drive=fwd air=turbo boost=1.1|idle=720 gears=7
skoda-octavia-2-0-tdi|Skoda|Octavia 2.0 TDI|2020|d|i4|81 95.5 16 5000|150@3500|340@1700-3000|1465 225|drive=fwd fuel=diesel air=turbo boost=1.3|idle=750 gears=7
shelby-cobra-427|Shelby|Cobra 427|1965|c|v8|107.7 96 10.5 6500|425@6000|650@3700|1068 265|heads=2|idle=850 cat=0 gears=4
nascar-cup-v8|NASCAR|Cup V8 5.9|2010|r|v8|106.3 82.6 12 9500|760@9000|690@7500|1540 320|heads=2 exhaust=open down=0.9|idle=1300 cat=0 gears=4 inLift=20 exLift=19 dIn=55
cadillac-ct5-v-blackwing|Cadillac|CT5-V Blackwing|2021|p|v8|103.25 92 10 6600|677@6500|893@3600|1870 320|heads=2 air=super boost=0.65|idle=600
land-rover-defender-td5|Land Rover|Defender Td5|1998|d|i5|84.45 88.95 19.5 4800|122@4200|300@1950|1900 135|drive=awd heads=2 fuel=diesel air=turbo boost=1.1|idle=760 gears=5 cda=1.4
range-rover-sport-svr|Land Rover|Range Rover Sport SVR|2017|p|v8|92.5 93 9.5 6800|575@6500|700@3500-5000|2310 283|drive=awd air=super boost=0.6|idle=600 gears=8 cda=1.05
mini-cooper-s-1965|Mini|Cooper S 1275 (1965)|1964|c|i4|70.6 81.3 9.75 6800|76@5800|107@3000|650 155|drive=fwd heads=2 style=0.5|idle=1000 cat=0 gears=4
mini-john-cooper-works|Mini|John Cooper Works|2019|p|i4|82 94.6 10.2 6700|231@5600|320@1450-4800|1285 246|drive=fwd air=turbo boost=0.8|idle=750 gears=8
bentley-continental-gt|Bentley|Continental GT W12|2018|p|w12|84 89.5 10.5 6300|635@6000|900@1350-4500|2244 333|drive=awd air=turbo boost=1|idle=600 gears=8
rolls-royce-phantom|Rolls-Royce|Phantom|2017|d|v12|92 84.6 10 5800|571@5000|900@1700-4000|2560 250|air=turbo boost=0.8|idle=550 gears=8 cda=0.9
saab-900-turbo|Saab|900 Turbo 16|1984|c|i4|90 78 9 6200|175@5300|273@3000|1280 210|drive=fwd air=turbo boost=0.8|idle=850 cat=0 gears=5
smart-fortwo|Smart|fortwo 1.0|2007|d|i3|72 81.8 11.4 6500|71@5800|92@4500|750 145|place=rear|idle=850 gears=5
cooper-climax|Cooper|T51 Climax (Formula 1)|1959|r|i4|94 89.9 11.9 7000|240@6750|288@5000|460 270|place=mid heads=2 exhaust=open down=0|idle=1300 itb=1 cat=0 gears=4
`;

// Figures compared with public sources in December 2026. The others were written from memory and may hold mistakes: corrections are welcome.
export const CHECKED = new Set(`ferrari-812-superfast ferrari-12cilindri ferrari-296-gtb ferrari-f2004 ferrari-enzo ferrari-laferrari lamborghini-temerario mclaren-artura mclaren-mp4-4 koenigsegg-jesko toyota-gr86 lamborghini-aventador-svj lamborghini-huracan-evo porsche-911-gt3-rs mclaren-720s maserati-mc20 lexus-lfa
mercedes-amg-gt-r bmw-m3-e92 bmw-m5-e60 audi-r8-v10 chevrolet-corvette-z06 abarth-595 alfa-romeo-147-gta fiat-panda-1-2 volkswagen-golf-1-5-tsi skoda-fabia-1-0-mpi toyota-yaris-hybrid`.split(/\s+/));

// how each one changes gear; whoever is not here has a lever. Milliseconds from letting go to pulling again, twin clutches the quickest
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
const boxOf = id => Object.keys(BOX).find(k => BOX[k].has(id)) || 'manual';
const shiftOf = (box, id, cls, year) => box === 'dct' ? (cls === 's' ? 150 : cls === 'p' ? 180 : 240) : box === 'seq' ? 60 : box === 'amt' ? (id === 'smart-fortwo' ? 700 : id === 'lamborghini-aventador-svj' ? 170 : 260) : box === 'auto' ? (cls === 'd' || year < 2010 ? 420 : 300) : cls === 'r' ? 260 : year < 1975 ? 620 : cls === 'c' ? 480 : cls === 'd' ? 520 : cls === 's' ? 380 : 400;

const words = s => Object.fromEntries(s.trim().split(/\s+/).filter(Boolean).map(w => { const [k, v] = w.split('='); return [k, isNaN(+v) ? v : +v]; }));
export const CARS = TABLE.trim().split('\n').map(line => {
  const [id, brand, model, year, cls, layout, eng, pw, tq, veh, opt, par] = line.split('|'), [bore, stroke, cr, redline] = eng.split(' ').map(Number);
  const [ps, psAt] = pw.split('@').map(Number), [nm, at] = tq.split('@'), [nmAt, nmTo] = at.split('-').map(Number), [mass, top] = veh.split(' ').map(Number);
  const L = SPECIAL[layout] ? { id: layout, ...SPECIAL[layout] } : layoutById(layout), cc = Math.PI / 4 * bore * bore * stroke * L.n / 1000;
  const o = words(opt), diesel = o.fuel === 'diesel', turbo = !!o.air, spec = ps / (cc / 1000) / (1 + 0.9 * (turbo ? o.boost : 0));
  const style = o.style ?? +(diesel ? 0.2 : Math.min(cls === 'r' ? 1 : 0.88, Math.max(0.03, (spec - 50) / 88))).toFixed(2);
  const simple = { layout: SPECIAL[layout] ? 'custom' : layout, cc: Math.round(cc), style, air: o.air || 'na', boost: o.boost || 0.8, exhaust: o.exhaust || (cls === 'd' || id === 'volkswagen-maggiolino' ? 'quiet' : 'sport'), fuel: o.fuel || 'petrol', heads: o.heads || 4, top, ...(o.place ? { place: o.place } : {}), ...(o.front ? { front: o.front } : {}), ...(o.cvt ? { cvt: 1 } : {}), drive: o.drive || 'rwd', grip: { s: 1.15, p: 1.05, d: 0.95, c: 0.87, r: 1.4 }[cls] };
  if (SPECIAL[layout]) simple.custom = L;
  // modern direct injection cools the charge: the engine behaves as if the fuel were better than it is
  const ron = diesel ? 95 : cls === 'r' ? (turbo ? 118 : 106) : +year >= 2005 ? (turbo ? 107 : 102) : turbo ? 102 : 99;
  // how the control unit holds the last revs: modern everyday cars gently, sports cars with a fast beat, old and American ones with a slow and hard one
  const hard = cls === 'c' || /^(ford-mustang|dodge-|nascar|chevrolet-camaro)/.test(id) || (cls === 'r' && +year < 1980), soft = diesel || (cls === 'd' && turbo) || /hybrid|rolls|bentley|cayenne|s-65/.test(id), lim = soft ? { limiter: 0, limHz: 18 } : hard ? { limiter: 2, limHz: 10 } : { limiter: 1, limHz: cls === 'd' ? 13 : cls === 'r' ? 24 : 18 };
  // the drag that lets this power reach the declared top speed, when the speed is not held back by electronics or gears
  const v = top / 3.6, cda = +Math.min(cls === 'r' ? 1.1 : 0.75, Math.max(0.5, (ps * 735.5 * 0.87 - 0.012 * mass * 9.81 * v) / (0.6 * v ** 3))).toFixed(2);
  const box = o.cvt ? 'cvt' : boxOf(id); simple.box = box;
  simple.fix = { bore, stroke, cr, redline, mass, cda, shiftKind: box === 'auto' ? 1 : box === 'manual' ? 2 : 0, shiftMs: shiftOf(box, id, cls, +year), ...lim, ron, ...words(par), ...(FIT[id] || {}) };
  if (simple.fix.boost) simple.boost = simple.fix.boost;
  if (simple.fix.vvt) simple.fix.vvtLo = Math.round(redline * 0.028) * 10;
  return { id, brand, model, year: +year, cls, layout: L, cc, ps, psAt, nm: +nm, nmAt, nmTo: nmTo || 0, byHand: /headFlow=/.test(par), own: words(par), down: o.down ?? { s: 0.4, r: 1.2 }[cls] ?? 0.1, simple };
});
export const carById = id => CARS.find(c => c.id === id);
