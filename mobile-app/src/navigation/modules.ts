import {CatalogKey} from '../types';
import {IconName} from '../components/ui';
export type ModuleKey = CatalogKey | 'rooms' | 'panchanga' | 'astrology';
export type Module = {key:ModuleKey;en:string;kn:string;icon:IconName;bg:string;fg:string};
export const modules:Module[]=[
  {key:'panchanga',en:'Panchanga',kn:'ಪಂಚಾಂಗ',icon:'sunny-outline',bg:'#F5E3BF',fg:'#995B1D'},
  {key:'poojas',en:'Temple pooja',kn:'ದೇವಸ್ಥಾನ ಪೂಜೆ',icon:'flame-outline',bg:'#F4DED7',fg:'#873C29'},
  {key:'temples',en:'Temples',kn:'ದೇವಸ್ಥಾನಗಳು',icon:'business-outline',bg:'#E0ECE6',fg:'#305D58'},
  {key:'rooms',en:'Temple stays',kn:'ದೇವಸ್ಥಾನ ವಸತಿ',icon:'bed-outline',bg:'#E9E3F0',fg:'#69557F'},
  {key:'products',en:'Pooja samagri',kn:'ಪೂಜಾ ಸಾಮಗ್ರಿ',icon:'basket-outline',bg:'#F5E3BF',fg:'#995B1D'},
  {key:'courses',en:'Gurukula',kn:'ಗುರುಕುಲ',icon:'school-outline',bg:'#E0ECE6',fg:'#305D58'},
  {key:'publications',en:'Publications',kn:'ಪ್ರಕಟಣೆಗಳು',icon:'book-outline',bg:'#F4DED7',fg:'#873C29'},
  {key:'services',en:'Seva & services',kn:'ಸೇವೆ ಮತ್ತು ಸೇವೆಗಳು',icon:'heart-outline',bg:'#E9E3F0',fg:'#69557F'},
  {key:'events',en:'Community',kn:'ಸಮುದಾಯ',icon:'people-outline',bg:'#E0ECE6',fg:'#305D58'},
  {key:'astrology',en:'Jyotishya',kn:'ಜ್ಯೋತಿಷ್ಯ',icon:'sparkles-outline',bg:'#F5E3BF',fg:'#995B1D'},
];
export const getModule=(key:ModuleKey)=>modules.find(m=>m.key===key)||{key, en:'Pandits',kn:'ಪಂಡಿತರು',icon:'person-outline' as IconName,bg:'#F5E3BF',fg:'#995B1D'};
