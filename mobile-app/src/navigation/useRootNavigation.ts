import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../types';
export function useRootNavigation() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  // A tab screen's immediate navigation object belongs to the tab router.
  // Walk up to the root stack so reset/navigate target the correct navigator.
  let root = navigation;
  let parent = root.getParent<NativeStackNavigationProp<RootStackParamList> | undefined>();
  while (parent) {
    root = parent;
    parent = root.getParent<NativeStackNavigationProp<RootStackParamList> | undefined>();
  }
  return root;
}
