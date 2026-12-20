// Ponto de entrada do pacote que vai para www/vendor/toranpu.js (npm run build:vendor)
import * as klondike from '@johnmorrisdotca/toranpu/klondike';
import * as freecell from '@johnmorrisdotca/toranpu/freecell';
import * as spider from '@johnmorrisdotca/toranpu/spider';
import { cardFaceSvg, cardFaceUrl } from '@johnmorrisdotca/toranpu/card-faces';
import { ENGLISH_PATTERN } from '@johnmorrisdotca/toranpu/card-faces/english';
import { REALISTIC } from '@johnmorrisdotca/toranpu/card-faces/realistic';
import { cardBackSvg, cardBackUrl } from '@johnmorrisdotca/toranpu/card-backs';
export { klondike, freecell, spider, cardFaceSvg, cardFaceUrl, ENGLISH_PATTERN, REALISTIC, cardBackSvg, cardBackUrl };
