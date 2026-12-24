import { Image, StyleSheet, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Icon, palette } from './ui';

const AVATAR_PIXELS = 256;

export function Avatar({
  image,
  name,
  size = 40,
}: {
  image: string | null;
  name?: string | null;
  size?: number;
}) {
  const shape = { width: size, height: size, borderRadius: size / 2 };
  if (image) {
    return (
      <Image
        source={{ uri: image }}
        accessibilityIgnoresInvertColors
        style={[styles.base, shape]}
      />
    );
  }
  const initial = Array.from(name?.trim() ?? '')[0]?.toUpperCase();
  return (
    <View style={[styles.base, shape]}>
      {initial ? (
        <Text style={[styles.initial, { fontSize: size * 0.42 }]}>{initial}</Text>
      ) : (
        <Icon name="person" size={size * 0.5} />
      )}
    </View>
  );
}

/** Lets the user pick a photo and returns a small square JPEG as base64, or null if they cancel. */
export async function pickAvatar(): Promise<string | null> {
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    aspect: [1, 1],
    quality: 1,
  });
  const photo = picked.canceled ? undefined : picked.assets[0];
  if (!photo) return null;
  const context = ImageManipulator.manipulate(photo.uri);
  if (photo.width !== photo.height) {
    const side = Math.min(photo.width, photo.height);
    context.crop({
      originX: Math.floor((photo.width - side) / 2),
      originY: Math.floor((photo.height - side) / 2),
      width: side,
      height: side,
    });
  }
  const rendered = await context
    .resize({ width: AVATAR_PIXELS, height: AVATAR_PIXELS })
    .renderAsync();
  const saved = await rendered.saveAsync({
    base64: true,
    compress: 0.7,
    format: SaveFormat.JPEG,
  });
  if (!saved.base64) throw new Error('The picture could not be read');
  return saved.base64.replace(/^data:[^,]*,/, '');
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: palette.accentSoft,
  },
  initial: {
    color: palette.primary,
    fontWeight: '800',
  },
});
