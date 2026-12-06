import { WoodfishPalette, definePalette } from './types';

/** Original Woodfish palettes (MIT), rendered into host formats by each app generator. */
export const ORIGINAL_PALETTES: readonly WoodfishPalette[] = [
  definePalette(
    'light',
    'Woodfish Light',
    'light',
    '#FBFAF7 #F3F1EC #ECE9E2 #FFFFFF #DDD8CE #24292F #57606A #737B85 #F1EEE6 #C9DCF7 #E2E8F2 #F6D58E #1F5FBF #FFFFFF #B4235A #CF222E #926100 #1F5FBF #147B33',
    '#B4235A #7B3FC4 #1F5FBF #0B7568 #3B7A1C #A04F00 #8A6200 #2B3A67 #0A6A8A #9B2F94 #8E3A55 #5B6370 #6A737D #B4235A #8A6200 #0B7568 #A04F00 #5F4BB6 #9B2F94 #7B3FC4 #CF222E',
    '#24292F #CF222E #147B33 #926100 #1F5FBF #7E4CDB #15777E #656E78 #57606A #A40E26 #007F32 #916500 #006CD2 #8251D2 #02788F #666F78',
    {
      activityBadgeGradient: 'linear-gradient(45deg, #1F5FBF, #B4235A)',
      activityBadgeTextColor: '#FFFFFF',
      tabBorderGradient: 'linear-gradient(to right, #1F5FBF, #7B3FC4, #B4235A, #0B7568)',
      runtime: {
        activityBadgeShadow: 'none',
        tabBorderShadow: 'none',
        tabBorderAnimationDuration: '6s',
      },
    },
    [10, '#1F5FBF #7B3FC4 #B4235A #A04F00 #0B7568 #1F5FBF', 1, 0, 0.35]
  ),
  definePalette(
    'black',
    'Woodfish Black',
    'dark',
    '#000000 #0A0A0A #050505 #111111 #1F1F1F #E6E6E6 #A3A3A3 #6B6B6B #0E0E0E #2A2440 #1C1A26 #45370D #EACD61 #141414 #EA618E #FF5C7A #EACD61 #61AFEA #3CEC85',
    '#EA618E #B78AFF #61AFEA #22ECDB #3CEC85 #FF9E64 #EACD61 #E6E6E6 #D9C9A3 #C79BFF #F28AAA #A3A3A3 #6E7D92 #EA618E #EACD61 #22ECDB #FF9E64 #7EE0D4 #C79BFF #B78AFF #FF5C7A',
    '#1A1A1A #FF5C7A #3CEC85 #EACD61 #61AFEA #B78AFF #22ECDB #D4D4D4 #6B6B6B #FF8197 #6AF5A2 #F5DD85 #8AC6F2 #CDB0FF #6BF5EA #FFFFFF',
    {
      activityBadgeGradient: 'linear-gradient(45deg, #EACD61, #EA618E)',
      activityBadgeTextColor: '#141414',
      tabBorderGradient: 'linear-gradient(to right, #EACD61, #EA618E, #3CEC85, #61AFEA)',
      runtime: {
        activityBadgeShadow: '0 0 10px rgb(234 97 142 / 35%)',
        tabBorderShadow: '0 0 8px rgb(97 175 234 / 30%)',
        tabBorderAnimationDuration: '4s',
      },
    },
    [8, '#EACD61 #EA618E #B78AFF #61AFEA #22ECDB #3CEC85 #EACD61', 2, 0, 0.7]
  ),
  definePalette(
    'neon',
    'Woodfish Neon',
    'dark',
    '#0D0B1E #110E27 #090716 #17133A #2A2356 #E8E3FF #A9A3D9 #6C6A99 #151232 #3A2A6E #251E4A #57224C #FF2E97 #0D0B1E #00E5FF #FF4D6D #FFE66D #00E5FF #01FFC3',
    '#FF2E97 #B967FF #00E5FF #01FFC3 #B8FF5A #FF9E3D #FFE66D #E8E3FF #8EC5FF #FF6AD5 #FF6AD5 #A9A3D9 #7A76B0 #FF2E97 #FFE66D #01FFC3 #FF9E3D #7DF9FF #FF6AD5 #B967FF #FF4D6D',
    '#1B1740 #FF4D6D #01FFC3 #FFE66D #00A3FF #B967FF #00E5FF #D9D4F5 #6C6A99 #FF7A93 #5CFFD8 #FFF09E #4DC0FF #D09BFF #7DF9FF #FFFFFF',
    {
      activityBadgeGradient: 'linear-gradient(45deg, #FF2E97, #00E5FF)',
      activityBadgeTextColor: '#0D0B1E',
      tabBorderGradient: 'linear-gradient(to right, #FF2E97, #B967FF, #00E5FF, #01FFC3)',
      runtime: {
        activityBadgeShadow: '0 0 12px rgb(255 46 151 / 45%)',
        tabBorderShadow: '0 0 10px rgb(0 229 255 / 40%)',
        tabBorderAnimationDuration: '3s',
      },
    },
    [6, '#FF2E97 #B967FF #00E5FF #01FFC3 #FFE66D #FF2E97', 2, 0, 0.8]
  ),
];
