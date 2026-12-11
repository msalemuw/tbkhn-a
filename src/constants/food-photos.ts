import type { ImageSourcePropType } from 'react-native';

/** One photo per food on the "What do you love to eat?" picker. Keys match public.food_tastes.key (supabase 0102). */
export const FOOD_PHOTOS: Record<string, ImageSourcePropType> = {
  egyptian: require('../../assets/food/egyptian.jpg'),
  grills: require('../../assets/food/grills.jpg'),
  seafood: require('../../assets/food/seafood.jpg'),
  soups: require('../../assets/food/soups.jpg'),
  levantine: require('../../assets/food/levantine.jpg'),
  pasta_pizza: require('../../assets/food/pasta_pizza.jpg'),
  burgers: require('../../assets/food/burgers.jpg'),
  asian: require('../../assets/food/asian.jpg'),
  mexican: require('../../assets/food/mexican.jpg'),
  indian: require('../../assets/food/indian.jpg'),
  breakfast: require('../../assets/food/breakfast.jpg'),
  oriental_sweets: require('../../assets/food/oriental_sweets.jpg'),
  desserts: require('../../assets/food/desserts.jpg'),
  healthy: require('../../assets/food/healthy.jpg'),
  drinks: require('../../assets/food/drinks.jpg'),
};
