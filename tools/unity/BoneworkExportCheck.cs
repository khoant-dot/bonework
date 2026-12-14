// Copy to Assets/Editor in a validation project with spine-unity 3.8 installed.
// Unity -batchmode -nographics -quit -projectPath <project> -executeMethod BoneworkExportCheck.Run
//   -boneworkCheckRoot Assets/<exports> -boneworkCheckReport <absolute report.json>
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Spine;
using Spine.Unity;
using UnityEditor;
using UnityEngine;
using Object = UnityEngine.Object;

public static class BoneworkExportCheck {
    [Serializable] public class Result {
        public string name, skeletonDataAsset, atlasAsset;
        public int bones, slots, skins, animations, samples, meshVertices;
        public bool passed;
        public string error;
    }
    [Serializable] public class Report { public string unityVersion; public List<Result> results = new List<Result>(); }

    public static void Run () {
        string root = Arg("-boneworkCheckRoot"), output = Arg("-boneworkCheckReport");
        if (string.IsNullOrEmpty(root) || string.IsNullOrEmpty(output)) throw new ArgumentException("Missing validation paths.");
        AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);
        var report = new Report { unityVersion = Application.unityVersion };
        foreach (string folder in AssetDatabase.GetSubFolders(root)) {
            var result = new Result { name = Path.GetFileName(folder) }; report.results.Add(result);
            GameObject go = null;
            try {
                result.skeletonDataAsset = Find("t:SkeletonDataAsset", folder);
                result.atlasAsset = Find("t:SpineAtlasAsset", folder);
                if (result.skeletonDataAsset == null || result.atlasAsset == null) throw new Exception("Automatic spine-unity import did not create skeleton/atlas assets.");
                var asset = AssetDatabase.LoadAssetAtPath<SkeletonDataAsset>(result.skeletonDataAsset);
                var data = asset.GetSkeletonData(false);
                if (data == null) throw new Exception("Stock spine-unity 3.8 rejected the exported JSON.");
                result.bones = data.Bones.Count; result.slots = data.Slots.Count;
                result.skins = data.Skins.Count; result.animations = data.Animations.Count;
                foreach (var skin in data.Skins) foreach (var animation in data.Animations) {
                    for (int frame = 0; frame <= 12; frame++) {
                        float time = animation.Duration * frame / 12f;
                        var skeleton = new Skeleton(data); skeleton.SetSkin(skin); skeleton.SetToSetupPose();
                        animation.Apply(skeleton, 0, time, false, null, 1f, MixBlend.Replace, MixDirection.In);
                        skeleton.UpdateWorldTransform();
                        foreach (var bone in skeleton.Bones) {
                            Check(bone.WorldX); Check(bone.WorldY); Check(bone.A); Check(bone.B); Check(bone.C); Check(bone.D);
                        }
                        foreach (var slot in skeleton.Slots) {
                            var mesh = slot.Attachment as MeshAttachment;
                            if (mesh == null) continue;
                            var vertices = new float[mesh.WorldVerticesLength];
                            mesh.ComputeWorldVertices(slot, 0, vertices.Length, vertices, 0, 2);
                            foreach (float v in vertices) Check(v);
                        }
                        result.samples++;
                    }
                }
                go = new GameObject("Bonework export check");
                var renderer = go.AddComponent<SkeletonAnimation>();
                renderer.skeletonDataAsset = asset; renderer.Initialize(true);
                if (data.Animations.Count > 0) renderer.AnimationState.SetAnimation(0, data.Animations.Items[0], true);
                renderer.Update(0.5f); renderer.LateUpdate();
                var generatedMesh = go.GetComponent<MeshFilter>().sharedMesh;
                if (generatedMesh == null || generatedMesh.vertexCount == 0) throw new Exception("SkeletonAnimation did not generate a mesh.");
                result.meshVertices = generatedMesh.vertexCount;
                foreach (var vertex in generatedMesh.vertices) { Check(vertex.x); Check(vertex.y); Check(vertex.z); }
                result.passed = true;
            } catch (Exception e) { result.error = e.ToString(); }
            finally { if (go != null) Object.DestroyImmediate(go); }
        }
        Directory.CreateDirectory(Path.GetDirectoryName(output));
        File.WriteAllText(output, JsonUtility.ToJson(report, true));
        if (report.results.Count == 0 || report.results.Any(r => !r.passed)) throw new Exception("Bonework export check failed: " + output);
        Debug.Log("Bonework export check passed " + report.results.Count + " bundles: " + output);
    }
    static string Find (string filter, string folder) { return AssetDatabase.FindAssets(filter, new[] { folder }).Select(AssetDatabase.GUIDToAssetPath).FirstOrDefault(); }
    static void Check (float value) { if (float.IsNaN(value) || float.IsInfinity(value)) throw new Exception("Non-finite runtime geometry."); }
    static string Arg (string key) {
        var args = Environment.GetCommandLineArgs(); int index = Array.IndexOf(args, key);
        return index >= 0 && index + 1 < args.Length ? args[index + 1] : null;
    }
}
