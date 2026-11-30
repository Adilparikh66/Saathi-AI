# Tests can import the app when run from the project root or backend folder.
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
