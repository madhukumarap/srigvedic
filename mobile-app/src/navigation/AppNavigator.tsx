import { OrdersScreen } from '../screens/ShopOrders';
import { StyledAlertHost } from '../components/StyledAlert';
import React from 'react';
import { Text, View, ActivityIndicator } from 'react-native';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useApp } from '../context/AppContext';
import { RootStackParamList, TabParamList } from '../types';
import { colors as c } from '../theme/colors';
import { Button, Notice, Screen, IconName } from '../components/ui';
import { Brand, OtpScreen, WelcomeScreen, CompleteProfileScreen } from '../screens/AuthScreens';
import { ExploreScreen, HomeScreen, PanchangaScreen } from '../screens/DiscoveryScreens';
import { CatalogScreen, DetailsScreen } from '../screens/CatalogScreens';
import { BookingsScreen, PoojaBookingScreen, RoomSearchScreen } from '../screens/BookingScreens';
import { CartScreen, ActivityScreen, ProfileEditScreen, ProfileScreen } from '../screens/AccountScreens';
import { getModule } from './modules';
import {
  AstrologyScreen,
  ConsultationScreen,
  ConsultationsScreen,
  PoojaProgramsScreen,
  ServiceRequestScreen,
  ServiceRequestsScreen,
  LearningScreen,
  TempleServicesScreen,
  CommunityScreen,
  CommunityDetailScreen,
} from '../screens/VedicScreens';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tabs = createBottomTabNavigator<TabParamList>();
const theme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: c.primary,
    background: c.background,
    card: c.background,
    text: c.text,
    border: c.border,
  },
};
function MainTabs() {
  const { cart, tr } = useApp();
  const icons: Record<keyof TabParamList, [IconName, IconName]> = {
    Home: ['home-outline', 'home'],
    Explore: ['compass-outline', 'compass'],
    Cart: ['bag-outline', 'bag'],
    Bookings: ['calendar-outline', 'calendar'],
    Profile: ['person-outline', 'person'],
  };
  return (
    <Tabs.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: c.primary,
        tabBarInactiveTintColor: c.muted,
        tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border, paddingTop: 5 },
        tabBarLabelStyle: { fontSize: 11, fontWeight: '700' },
        tabBarIcon: ({ focused, color, size }) => (
          <Ionicons name={icons[route.name][focused ? 1 : 0]} color={color} size={size} />
        ),
      })}
    >
      <Tabs.Screen name="Home" component={HomeScreen} options={{ title: tr('Home', 'ಮುಖಪುಟ') }} />
      <Tabs.Screen
        name="Explore"
        component={ExploreScreen}
        options={{ title: tr('Explore', 'ಅನ್ವೇಷಣೆ') }}
      />
      <Tabs.Screen
        name="Cart"
        component={CartScreen}
        options={{
          title: tr('Cart', 'ಕಾರ್ಟ್'),
          tabBarBadge: cart.length ? cart.reduce((n, x) => n + x.quantity, 0) : undefined,
          tabBarBadgeStyle: { backgroundColor: c.primary },
        }}
      />
      <Tabs.Screen
        name="Bookings"
        component={BookingsScreen}
        options={{ title: tr('Bookings', 'ಬುಕ್ಕಿಂಗ್') }}
      />
      <Tabs.Screen name="Profile" component={ProfileScreen} options={{ title: tr('Profile', 'ವಿವರ') }} />
    </Tabs.Navigator>
  );
}
export default function AppNavigator() {
  const { ready, bootError, restore, signOut, token, tr } = useApp();
  const [guestError, setGuestError] = React.useState('');
  if (!ready || bootError)
    return (
      <Screen auth style={{ justifyContent: 'center' }}>
        <Brand />
        {!ready ? (
          <ActivityIndicator color={c.primary} size="large" />
        ) : (
          <>
            <Notice danger text={bootError} />
            {!!guestError && <Notice danger text={guestError} />}
            <Button title={tr('Retry connection', 'ಸಂಪರ್ಕ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ')} onPress={() => void restore()} />
            <Button
              outline
              title={tr('Continue without saved session', 'ಉಳಿಸಿದ ಸೆಷನ್ ಇಲ್ಲದೆ ಮುಂದುವರಿಯಿರಿ')}
              onPress={() =>
                void signOut().catch(() => setGuestError('Unable to remove saved session.'))
              }
            />
          </>
        )}
      </Screen>
    );
  return (
    <NavigationContainer theme={theme}>
      <Stack.Navigator
        initialRouteName={token ? 'Main' : 'Welcome'}
        screenOptions={{
          headerStyle: { backgroundColor: c.background },
          headerTintColor: c.primaryDark,
          headerShadowVisible: false,
          headerTitleStyle: { fontWeight: '800' },
          contentStyle: { backgroundColor: c.background },
          headerBackButtonDisplayMode: 'minimal',
        }}
      >
        <Stack.Screen name="Welcome" component={WelcomeScreen} options={{ headerShown: false }} />
        <Stack.Screen
          name="Otp"
          component={OtpScreen}
          options={{ title: tr('Verification', 'ಪರಿಶೀಲನೆ') }}
        />
        <Stack.Screen
          name="CompleteProfile"
          component={CompleteProfileScreen}
          options={{ title: tr('Complete profile', 'ವಿವರಗಳನ್ನು ಪೂರ್ಣಗೊಳಿಸಿ') }}
        />
        <Stack.Screen
          name="Main"
          component={MainTabs}
          options={{ title: tr('Sri G Vedic', 'ಶ್ರೀ ಜಿ ವೇದಿಕ್'), headerBackVisible: false }}
        />
        <Stack.Screen
          name="Catalog"
          component={CatalogScreen}
          options={({ route }) => ({
            title: tr(getModule(route.params.module).en, getModule(route.params.module).kn),
          })}
        />
        <Stack.Screen
          name="Details"
          component={DetailsScreen}
          options={{ title: tr('Details', 'ವಿವರಗಳು') }}
        />
        <Stack.Screen
          name="Panchanga"
          component={PanchangaScreen}
          options={{ title: tr('Panchanga', 'ಪಂಚಾಂಗ') }}
        />
        <Stack.Screen
          name="Astrology"
          component={AstrologyScreen}
          options={{ title: tr('Jyotishya', 'ಜ್ಯೋತಿಷ್ಯ') }}
        />
        <Stack.Screen
          name="Consultation"
          component={ConsultationScreen}
          options={{ title: tr('Consultation', 'ಸಮಾಲೋಚನೆ') }}
        />
        <Stack.Screen
          name="Consultations"
          component={ConsultationsScreen}
          options={{ title: tr('My consultations', 'ನನ್ನ ಸಮಾಲೋಚನೆಗಳು') }}
        />
        <Stack.Screen
          name="PoojaPrograms"
          component={PoojaProgramsScreen}
          options={{ title: tr('Pooja programmes', 'ಪೂಜಾ ಕಾರ್ಯಕ್ರಮಗಳು') }}
        />
        <Stack.Screen
          name="ServiceRequest"
          component={ServiceRequestScreen}
          options={{ title: tr('Request service', 'ಸೇವೆ ವಿನಂತಿಸಿ') }}
        />
        <Stack.Screen
          name="ServiceRequests"
          component={ServiceRequestsScreen}
          options={{ title: tr('My service requests', 'ನನ್ನ ಸೇವಾ ವಿನಂತಿಗಳು') }}
        />
        <Stack.Screen
          name="Learning"
          component={LearningScreen}
          options={{ title: tr('Vedic education', 'ವೈದಿಕ ಶಿಕ್ಷಣ') }}
        />
        <Stack.Screen
          name="TempleServices"
          component={TempleServicesScreen}
          options={{ title: tr('Temple services', 'ದೇವಾಲಯ ಸೇವೆಗಳು') }}
        />
        <Stack.Screen
          name="Community"
          component={CommunityScreen}
          options={{ title: tr('Community', 'ಸಮುದಾಯ') }}
        />
        <Stack.Screen
          name="CommunityDetail"
          component={CommunityDetailScreen}
          options={{ title: tr('Community', 'ಸಮುದಾಯ') }}
        />
        <Stack.Screen
          name="PoojaBooking"
          component={PoojaBookingScreen}
          options={{ title: tr('Book pooja', 'ಪೂಜೆ ಬುಕ್ ಮಾಡಿ') }}
        />
        <Stack.Screen
          name="RoomSearch"
          component={RoomSearchScreen}
          options={{ title: tr('Temple stays', 'ದೇವಸ್ಥಾನ ವಸತಿ') }}
        />
        <Stack.Screen
          name="ProfileEdit"
          component={ProfileEditScreen}
          options={{ title: tr('Edit profile', 'ವಿವರ ಸಂಪಾದಿಸಿ') }}
        />
        <Stack.Screen
          name="Orders"
          component={OrdersScreen}
          options={{ title: tr('My orders', 'ನನ್ನ ಆರ್ಡರ್‌ಗಳು') }}
        />
        <Stack.Screen
          name="Activity"
          component={ActivityScreen}
          options={{ title: tr('Updates and payments', 'ನವೀಕರಣಗಳು ಮತ್ತು ಪಾವತಿಗಳು') }}
        />
      </Stack.Navigator>
      <StyledAlertHost />
    </NavigationContainer>
  );
}
