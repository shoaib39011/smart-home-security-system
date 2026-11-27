import os
import cv2
import numpy as np
from facenet_pytorch import MTCNN, InceptionResnetV1
import torch

def cosine_distance(u, v):
    dot_product = np.dot(u, v)
    norm_u = np.linalg.norm(u)
    norm_v = np.linalg.norm(v)
    if norm_u == 0 or norm_v == 0:
        return 1.0
    cosine_sim = dot_product / (norm_u * norm_v)
    return float(1.0 - cosine_sim)

class FaceRecognitionEngine:
    def __init__(self, device='cpu'):
        self.device = torch.device(device)
        print(f"Initializing Face Recognition Engine on {self.device}...")
        
        self.mtcnn = MTCNN(
            keep_all=True, 
            device=self.device,
            thresholds=[0.6, 0.7, 0.7]
        )
        
        self.resnet = InceptionResnetV1(pretrained='vggface2').eval().to(self.device)
        
        self.known_embeddings = []
        self.known_names = []
        
    def load_known_faces(self, db_users):
        self.known_embeddings = []
        self.known_names = []
        for user in db_users:
            if user.embedding:
                self.known_embeddings.append(np.array(user.embedding))
                self.known_names.append(user.name)
        print(f"Loaded {len(self.known_names)} known faces.")

    def get_embedding(self, face_pixels):
        face_pixels = cv2.resize(face_pixels, (160, 160))
        mean, std = face_pixels.mean(), face_pixels.std()
        face_pixels = (face_pixels - mean) / (std + 1e-7)
        face_tensor = torch.tensor(face_pixels.transpose(2, 0, 1)).float().unsqueeze(0).to(self.device)
        
        with torch.no_grad():
            embedding = self.resnet(face_tensor).cpu().numpy()[0]
        return embedding

    def recognize_faces(self, frame, min_confidence=0.80):
        rgb_frame = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        
        boxes, probs = self.mtcnn.detect(rgb_frame)
        results = []
        
        if boxes is not None:
            for box, prob in zip(boxes, probs):
                if prob < 0.85:
                    continue
                
                x1, y1, x2, y2 = [int(b) for b in box]
                x1, y1 = max(0, x1), max(0, y1)
                x2, y2 = min(frame.shape[1], x2), min(frame.shape[0], y2)
                
                face_crop = rgb_frame[y1:y2, x1:x2]
                
                if face_crop.size == 0:
                    continue
                
                emb = self.get_embedding(face_crop)
                
                best_match_name = "Unknown"
                best_dist = float("inf")
                
                for known_name, known_emb in zip(self.known_names, self.known_embeddings):
                    dist = cosine_distance(emb, known_emb)
                    if dist < best_dist:
                        best_dist = dist
                        best_match_name = known_name
                
                confidence = max(0.0, min(1.0, 1.0 - (best_dist / 2.0))) if best_dist != float("inf") else 0.0
                
                # Only recognize as registered user if confidence level is > 80% (0.80), else Unknown
                is_recognized = (confidence > min_confidence) and (best_match_name != "Unknown")
                
                results.append({
                    "box": (x1, y1, x2, y2),
                    "name": best_match_name if is_recognized else "Unknown",
                    "confidence": float(confidence),
                    "is_recognized": is_recognized,
                    "embedding": emb.tolist(),
                    "face_crop_bgr": frame[y1:y2, x1:x2].copy()
                })
                
        return results

face_engine = FaceRecognitionEngine()
