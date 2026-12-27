import React, { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

type Props = { label: string; value: string; onChangeText: (value: string) => void; editable?: boolean; minimumDate?: string; maximumDate?: string };
const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const monthTitle = (y: number, m: number) => new Date(y, m, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
export function CalendarField({ label, value, onChangeText, editable = true, minimumDate, maximumDate }: Props) {
  const [visible, setVisible] = useState(false);
  const [month, setMonth] = useState(() => { const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00`) : new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const y = month.getFullYear(), m = month.getMonth();
  const first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate();
  return <View style={{ marginBottom: 15, gap: 6 }}>
    <Text style={styles.label}>{label}</Text>
    <Pressable disabled={!editable} accessibilityRole="button" onPress={() => setVisible(true)} style={styles.field}><Text style={styles.value}>{value || 'Select date'}</Text><Text style={styles.symbol}>▦</Text></Pressable>
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}><View style={styles.overlay}><View style={styles.panel}>
      <Text style={styles.title}>Select date</Text>
      <View style={styles.nav}><Pressable onPress={() => setMonth(new Date(y, m - 1, 1))}><Text style={styles.navText}>‹</Text></Pressable><Text style={styles.month}>{monthTitle(y, m)}</Text><Pressable onPress={() => setMonth(new Date(y, m + 1, 1))}><Text style={styles.navText}>›</Text></Pressable></View>
      <View style={styles.grid}>{['S','M','T','W','T','F','S'].map((d,i) => <View key={i} style={styles.cell}><Text style={styles.weekday}>{d}</Text></View>)}{Array.from({length: first},(_,i) => <View key={`blank${i}`} style={styles.cell}/>)}{Array.from({length: days},(_,i) => {const day=iso(y,m,i+1), disabled=!!((minimumDate && day < minimumDate) || (maximumDate && day > maximumDate));return <Pressable key={day} disabled={disabled} style={[styles.cell, day===value && styles.selected]} onPress={() => {onChangeText(day);setVisible(false);}}><Text style={[styles.day, disabled && styles.disabled, day===value && styles.selectedText]}>{i+1}</Text></Pressable>;})}</View>
      <Pressable onPress={() => setVisible(false)} style={styles.close}><Text style={styles.closeText}>Cancel</Text></Pressable>
    </View></View></Modal>
  </View>;
}
export function TimeField({ label, value, onChangeText, editable = true }: Props) {
  const [visible, setVisible] = useState(false);
  const [hour, setHour] = useState(Number(value.split(':')[0]) || 0);
  const [minute, setMinute] = useState(Number(value.split(':')[1]) || 0);
  return <View style={{ marginBottom: 15, gap: 6 }}><Text style={styles.label}>{label}</Text><Pressable disabled={!editable} accessibilityRole="button" onPress={() => setVisible(true)} style={styles.field}><Text style={styles.value}>{value || 'Select time'}</Text><Text style={styles.symbol}>◷</Text></Pressable>
    <Modal visible={visible} transparent animationType="fade" onRequestClose={() => setVisible(false)}><View style={styles.overlay}><View style={styles.panel}><Text style={styles.title}>Select time (24-hour)</Text><View style={styles.timeRow}><ScrollView style={styles.timeColumn} nestedScrollEnabled>{Array.from({length:24},(_,i) => <Pressable key={i} onPress={() => setHour(i)} style={[styles.timeChoice, hour===i && styles.selected]}><Text style={[styles.day, hour===i && styles.selectedText]}>{pad(i)}</Text></Pressable>)}</ScrollView><Text style={styles.colon}>:</Text><ScrollView style={styles.timeColumn} nestedScrollEnabled>{Array.from({length:60},(_,i) => <Pressable key={i} onPress={() => setMinute(i)} style={[styles.timeChoice, minute===i && styles.selected]}><Text style={[styles.day, minute===i && styles.selectedText]}>{pad(i)}</Text></Pressable>)}</ScrollView></View><View style={styles.footer}><Pressable onPress={() => setVisible(false)} style={styles.close}><Text style={styles.closeText}>Cancel</Text></Pressable><Pressable style={styles.save} onPress={() => {onChangeText(`${pad(hour)}:${pad(minute)}`);setVisible(false);}}><Text style={styles.saveText}>Set time</Text></Pressable></View></View></View></Modal>
  </View>;
}
const styles = StyleSheet.create({label:{fontSize:14,fontWeight:'600',color:'#554238'},field:{borderWidth:1,borderColor:'#E4D7C9',backgroundColor:'#FFF',borderRadius:12,minHeight:50,paddingHorizontal:14,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},value:{fontSize:15,color:'#3D302A'},symbol:{fontSize:23,color:'#873C29'},overlay:{flex:1,backgroundColor:'rgba(20,15,12,0.55)',justifyContent:'center',padding:20},panel:{backgroundColor:'#FFFDF9',borderRadius:24,padding:20,elevation:12},title:{fontSize:21,fontWeight:'800',color:'#39231C',marginBottom:16},nav:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginBottom:12},navText:{fontSize:32,color:'#873C29',paddingHorizontal:12},month:{fontSize:17,fontWeight:'700',color:'#39231C'},grid:{flexDirection:'row',flexWrap:'wrap'},cell:{width:'14.2857%',height:43,alignItems:'center',justifyContent:'center',borderRadius:12},weekday:{fontWeight:'700',color:'#86796E'},day:{fontSize:15,color:'#39231C'},disabled:{color:'#D4C8BE'},selected:{backgroundColor:'#873C29',borderRadius:12},selectedText:{color:'#FFF',fontWeight:'800'},close:{padding:13,alignItems:'center',flex:1},closeText:{color:'#873C29',fontWeight:'700'},timeRow:{flexDirection:'row',justifyContent:'center',alignItems:'center',gap:12},timeColumn:{height:230,flex:1},timeChoice:{height:45,alignItems:'center',justifyContent:'center'},colon:{fontSize:25,fontWeight:'700'},footer:{flexDirection:'row',marginTop:18},save:{backgroundColor:'#873C29',borderRadius:12,padding:13,alignItems:'center',flex:1},saveText:{color:'#FFF',fontWeight:'700'}});
