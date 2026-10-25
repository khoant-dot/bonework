// Dumps per-frame poses computed by spine-csharp (spine-unity 3.8) for every Bonework export in
// Assets/BoneworkCheck/<folder>/bonework/, so tests/user-data/unity-pose.test.ts can compare them with
// Bonework's own poseAt. Copy into an Editor folder of a Unity project that has spine-unity 3.8 and run:
//   Unity -batchmode -quit -projectPath <project> -executeMethod BoneworkDump.Run -dumpDir <folder>
using System;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Text;
using Spine;
using Spine.Unity;
using UnityEditor;
using UnityEngine;
using Animation = Spine.Animation;

public static class BoneworkDump {
	const float Fps = 30f;
	static readonly CultureInfo Inv = CultureInfo.InvariantCulture;

	public static void Run () {
		string dumpDir = ArgAfter("-dumpDir");
		if (string.IsNullOrEmpty(dumpDir)) throw new ArgumentException("missing -dumpDir <folder>");
		Directory.CreateDirectory(dumpDir);
		AssetDatabase.Refresh();
		int written = 0;
		foreach (string folder in AssetDatabase.GetSubFolders("Assets/BoneworkCheck")) {
			string dir = folder + "/bonework";
			if (!AssetDatabase.IsValidFolder(dir)) continue;
			string name = Path.GetFileName(folder);
			try {
				written += Dump(dir, name, dumpDir) ? 1 : 0;
			} catch (Exception e) {
				Debug.LogError("BoneworkDump " + name + ": " + e);
			}
		}
		Debug.Log("BoneworkDump wrote " + written + " skeleton dumps to " + dumpDir);
	}

	static bool Dump (string dir, string name, string dumpDir) {
		var jsonGuid = AssetDatabase.FindAssets("t:TextAsset", new[] { dir })
			.Select(AssetDatabase.GUIDToAssetPath).FirstOrDefault(p => p.EndsWith(".json", StringComparison.OrdinalIgnoreCase));
		if (jsonGuid == null) { Debug.LogWarning("BoneworkDump " + name + ": no json"); return false; }
		var json = AssetDatabase.LoadAssetAtPath<TextAsset>(jsonGuid);
		var atlases = AssetDatabase.FindAssets("t:SpineAtlasAsset", new[] { dir })
			.Select(g => AssetDatabase.LoadAssetAtPath<AtlasAssetBase>(AssetDatabase.GUIDToAssetPath(g))).Where(a => a != null).ToArray();
		if (atlases.Length == 0) { Debug.LogWarning("BoneworkDump " + name + ": no atlas asset"); return false; }
		// Scale 1 (not spine-unity's default 0.01) so positions are in the same units as Bonework.
		var data = SkeletonDataAsset.CreateRuntimeInstance(json, atlases, false, 1f).GetSkeletonData(false);
		if (data == null) { Debug.LogWarning("BoneworkDump " + name + ": GetSkeletonData failed"); return false; }

		var sb = new StringBuilder();
		sb.Append("{\"skeleton\":").Append(Str(name)).Append(",\"file\":").Append(Str(Path.GetFileName(jsonGuid)))
			.Append(",\"fps\":30,\"samples\":[");
		bool first = true;
		var skins = data.Skins.ToArray();
		for (int si = 0; si < skins.Length; si++) {
			foreach (Animation anim in data.Animations) {
				foreach (float t in Times(anim.Duration)) {
					var sk = new Skeleton(data);
					sk.SetSkin(skins[si]);
					sk.SetToSetupPose();
					anim.Apply(sk, t, t, false, null, 1f, MixBlend.Setup, MixDirection.In);
					sk.UpdateWorldTransform();
					if (!first) sb.Append(',');
					first = false;
					sb.Append("{\"skin\":").Append(Str(skins[si].Name)).Append(",\"animation\":").Append(Str(anim.Name))
						.Append(",\"time\":").Append(F(t));
					if (si == 0) {   // bone transforms do not depend on the skin
						sb.Append(",\"bones\":[");
						for (int b = 0; b < sk.Bones.Count; b++) {
							var bone = sk.Bones.Items[b];
							if (b > 0) sb.Append(',');
							sb.Append("{\"name\":").Append(Str(bone.Data.Name)).Append(",\"a\":").Append(F(bone.A)).Append(",\"b\":").Append(F(bone.B))
								.Append(",\"c\":").Append(F(bone.C)).Append(",\"d\":").Append(F(bone.D))
								.Append(",\"x\":").Append(F(bone.WorldX)).Append(",\"y\":").Append(F(bone.WorldY)).Append('}');
						}
						sb.Append(']');
					}
					sb.Append(",\"slots\":[");
					for (int s = 0; s < sk.Slots.Count; s++) {
						var slot = sk.Slots.Items[s];
						if (s > 0) sb.Append(',');
						sb.Append("{\"name\":").Append(Str(slot.Data.Name)).Append(",\"attachment\":").Append(Str(slot.Attachment == null ? "" : slot.Attachment.Name)).Append('}');
					}
					sb.Append("],\"drawOrder\":[");
					for (int s = 0; s < sk.DrawOrder.Count; s++) {
						if (s > 0) sb.Append(',');
						sb.Append(Str(sk.DrawOrder.Items[s].Data.Name));
					}
					sb.Append("]}");
				}
			}
		}
		sb.Append("]}");
		File.WriteAllText(Path.Combine(dumpDir, name + ".json"), sb.ToString(), new UTF8Encoding(false));
		return true;
	}

	static float[] Times (float duration) {
		int n = (int)Math.Floor(duration * Fps + 1e-4);
		var ts = Enumerable.Range(0, n + 1).Select(k => k / Fps).ToList();
		if (duration - ts[ts.Count - 1] > 1e-5f) ts.Add(duration);
		return ts.ToArray();
	}

	static string F (float v) { return v.ToString("R", Inv); }

	static string Str (string s) {
		var sb = new StringBuilder("\"");
		foreach (char c in s) {
			if (c == '"' || c == (char)92) sb.Append((char)92).Append(c);
			else if (c < ' ') sb.Append("\\u").Append(((int)c).ToString("x4"));
			else sb.Append(c);
		}
		return sb.Append('"').ToString();
	}

	static string ArgAfter (string flag) {
		var args = Environment.GetCommandLineArgs();
		int i = Array.IndexOf(args, flag);
		return i >= 0 && i + 1 < args.Length ? args[i + 1] : null;
	}
}
