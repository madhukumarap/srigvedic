import React, { useEffect, useState } from 'react';
import { Alert as NativeAlert, Modal, Pressable, StyleSheet, Text, View } from 'react-native';

type AlertButton = { text?: string; onPress?: () => void; style?: 'default' | 'cancel' | 'destructive' };
type AlertInfo = { title: string; message?: string; buttons: AlertButton[] };
let notify: ((info: AlertInfo) => void) | null = null;
/** Drop-in replacement for Alert.alert used throughout the app. */
export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[]) {
    if (notify) notify({ title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }] });
    else NativeAlert.alert(title, message, buttons);
  },
};
export function StyledAlertHost() {
  const [current, setCurrent] = useState<AlertInfo | null>(null);
  useEffect(() => { notify = setCurrent; return () => { notify = null; }; }, []);
  return <Modal visible={!!current} transparent animationType="fade" statusBarTranslucent onRequestClose={() => setCurrent(null)}>
    <View style={styles.overlay}><View style={styles.panel}>
      <View style={styles.icon}><Text style={styles.iconText}>{current?.buttons.some(b => b.style === 'destructive') ? '!' : '✓'}</Text></View>
      <Text accessibilityRole="header" style={styles.title}>{current?.title}</Text>
      {!!current?.message && <Text style={styles.message}>{current.message}</Text>}
      <View style={styles.actions}>{current?.buttons.map((b, i) => <Pressable key={i} accessibilityRole="button" style={[styles.button, i === current.buttons.length - 1 ? styles.primary : styles.secondary, b.style === 'destructive' && styles.danger]} onPress={() => {setCurrent(null); b.onPress?.();}}><Text style={[styles.buttonText, i !== current.buttons.length - 1 && styles.secondaryText]}>{b.text || 'OK'}</Text></Pressable>)}</View>
    </View></View>
  </Modal>;
}
const styles=StyleSheet.create({overlay:{flex:1,backgroundColor:'rgba(19,15,13,0.6)',justifyContent:'center',padding:24},panel:{backgroundColor:'#FFFDF9',borderRadius:26,padding:24,alignItems:'center',elevation:15},icon:{width:60,height:60,borderRadius:30,backgroundColor:'#F5E7D9',justifyContent:'center',alignItems:'center',marginBottom:14},iconText:{fontSize:28,color:'#873C29',fontWeight:'800'},title:{fontSize:21,fontWeight:'800',color:'#33231E',textAlign:'center',marginBottom:10},message:{fontSize:15,lineHeight:23,color:'#6B5B51',textAlign:'center',marginBottom:18},actions:{width:'100%',flexDirection:'row',gap:10,flexWrap:'wrap'},button:{flexGrow:1,minWidth:90,borderRadius:13,minHeight:48,justifyContent:'center',alignItems:'center',paddingHorizontal:12},primary:{backgroundColor:'#873C29'},secondary:{backgroundColor:'#F4ECE6'},danger:{backgroundColor:'#B42318'},buttonText:{fontWeight:'800',color:'#FFF',textAlign:'center'},secondaryText:{color:'#873C29'}});
